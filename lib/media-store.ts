import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import type { PoolClient } from "pg";
import { digest } from "./password.mjs";
import type { Member } from "./desk";

export class MediaError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export const assetId = z.number().int().positive().max(2147483647);
const metadata = z.object({
  station: z.string().min(1).max(80).nullable(),
  caption: z.string().trim().max(500),
  alt: z.string().trim().min(1, "Add an image description.").max(500),
});
const maxBytes = 10 * 1024 * 1024;
const duplicate =
  "This image is already in the library. Select the existing image instead.";

async function encode(input: Buffer) {
  const signature = input.toString("hex", 0, 12);
  const format = signature.startsWith("ffd8ff")
    ? "jpeg"
    : signature.startsWith("89504e470d0a1a0a")
      ? "png"
      : signature.startsWith("52494646") && signature.endsWith("57454250")
        ? "webp"
        : null;
  if (!format) throw new MediaError("Select a JPEG, PNG or WebP image.");
  try {
    const source = sharp(input, {
      limitInputPixels: 32000000,
      failOn: "warning",
    });
    const meta = await source.metadata();
    if (
      meta.format !== format ||
      (meta.pages ?? 1) > 1 ||
      (format === "png" && hasAnimationChunk(input))
    )
      throw new MediaError(
        "Only still JPEG, PNG and WebP images are supported.",
      );
    const prepared = source
      .rotate()
      .resize({
        width: 3200,
        height: 3200,
        fit: "inside",
        withoutEnlargement: true,
      });
    const output =
      format === "png"
        ? prepared.png({ compressionLevel: 9 })
        : format === "jpeg"
          ? prepared.jpeg({ quality: 90, mozjpeg: true })
          : prepared.webp({ quality: 90 });
    const { data, info } = await output.toBuffer({ resolveWithObject: true });
    if (data.length > maxBytes)
      throw new MediaError(
        "The processed image exceeds 10 MB. Reduce the dimensions first.",
        413,
      );
    const thumbnail = await sharp(data)
      .resize({
        width: 480,
        height: 480,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer();
    return { data, thumbnail, format, width: info.width, height: info.height };
  } catch (e) {
    if (e instanceof MediaError) throw e;
    throw new MediaError(
      "Cannot decode this image. Use a valid still image up to 32 megapixels.",
    );
  }
}
function hasAnimationChunk(input: Buffer) {
  for (
    let offset = 8;
    offset + 12 <= input.length;
    offset += 12 + input.readUInt32BE(offset)
  ) {
    const name = input.toString("ascii", offset + 4, offset + 8);
    if (name === "acTL") return true;
    if (name === "IDAT") return false;
  }
  return false;
}

async function checkStation(c: PoolClient, key: string | null) {
  if (
    key &&
    !(
      await c.query("SELECT 1 FROM stations WHERE station=$1 FOR KEY SHARE", [
        key,
      ])
    ).rowCount
  )
    throw new MediaError("Station changed. Refresh the library.", 409);
}

export async function upload(c: PoolClient, req: NextRequest, me: Member) {
  if (me.role === "Viewer") throw new MediaError("Read-only access.", 403);
  const size = Number(req.headers.get("content-length"));
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxBytes + 65536)
    throw new MediaError("Select one image up to 10 MB.", 413);
  const form = await req.formData().catch(() => null);
  if (!form || form.getAll("image").length !== 1)
    throw new MediaError("Choose a single image.");
  const file = form.get("image");
  if (!file || typeof file === "string" || !file.size || file.size > maxBytes)
    throw new MediaError("Select one image up to 10 MB.", 413);
  const f = metadata.parse({
    station: form.get("station") || null,
    caption: form.get("caption") ?? "",
    alt: form.get("alt"),
  });
  await checkStation(c, f.station);
  const input = Buffer.from(await file.arrayBuffer());
  const hash = digest(input);
  if (
    (
      await c.query(
        "SELECT id FROM media WHERE original_hash=$1 OR image_hash=$1",
        [hash],
      )
    ).rowCount
  )
    throw new MediaError(duplicate, 409);
  const { format, width, height, data, thumbnail } = await encode(input);
  const stem =
    file.name
      .split(/[\\/]/)
      .pop()!
      .replace(/\.[^.]*$/, "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .slice(0, 120) || "photo";
  const name = stem + "." + (format === "jpeg" ? "jpg" : format);
  const inserted = await c.query(
    `INSERT INTO media(station,uploader,filename,caption,alt,format,width,height,bytes,original_hash,image_hash,image,thumbnail)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT DO NOTHING RETURNING id`,
    [
      f.station,
      me.id,
      name,
      f.caption,
      f.alt,
      format,
      width,
      height,
      data.length,
      hash,
      digest(data),
      data,
      thumbnail,
    ],
  );
  if (!inserted.rowCount) throw new MediaError(duplicate, 409);
  await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
    me.id,
    "uploaded image · " + name,
  ]);
  return NextResponse.json({ mediaId: inserted.rows[0].id });
}

export async function readImage(c: PoolClient, query: URLSearchParams) {
  const id = assetId.parse(Number(query.get("image")));
  const thumb = query.get("size") === "thumb";
  const { rows } = await c.query(
    thumb
      ? "SELECT thumbnail AS data, 'webp' AS format FROM media WHERE id=$1"
      : "SELECT image AS data,format FROM media WHERE id=$1",
    [id],
  );
  const row = rows[0];
  if (!row) throw new MediaError("Image no longer available.", 404);
  const ext = row.format === "jpeg" ? "jpg" : row.format;
  return new NextResponse(new Uint8Array(row.data), {
    headers: {
      "Content-Type": "image/" + row.format,
      "Content-Disposition":
        (query.get("download") === "1" ? "attachment" : "inline") +
        '; filename="ANRVS-' +
        id +
        "." +
        ext +
        '"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

export async function changeImage(
  c: PoolClient,
  me: Member,
  input: Record<string, unknown>,
) {
  const id = assetId.parse(input.mediaId);
  const removing = input.action === "deleteImage";
  const image = (
    await c.query(
      "SELECT uploader,filename,revision FROM media WHERE id=$1 FOR UPDATE",
      [id],
    )
  ).rows[0];
  if (!image || image.revision !== input.revision)
    throw new MediaError("Image changed. Refresh the library.", 409);
  if (me.role !== "Admin" && (removing || image.uploader !== me.id))
    throw new MediaError("You cannot change this image.", 403);
  if (
    (await c.query("SELECT 1 FROM item_media WHERE media_id=$1 LIMIT 1", [id]))
      .rowCount
  )
    throw new MediaError(
      "This image is attached to a saved post. Its details and file are protected.",
      409,
    );
  if (removing) await c.query("DELETE FROM media WHERE id=$1", [id]);
  else {
    const f = metadata.parse(input);
    await checkStation(c, f.station);
    await c.query(
      "UPDATE media SET station=$2,caption=$3,alt=$4,revision=revision+1 WHERE id=$1",
      [id, f.station, f.caption, f.alt],
    );
  }
  await c.query("INSERT INTO events(actor,action) VALUES($1,$2)", [
    me.id,
    (removing ? "deleted image · " : "edited image details · ") +
      image.filename,
  ]);
  return NextResponse.json({ mediaId: id });
}

export async function setImages(
  c: PoolClient,
  id: number,
  kind: string,
  station: string,
  ids: number[],
) {
  if (ids.length) {
    if (kind !== "Post")
      throw new MediaError("Images can only be attached to posts.");
    const allowed = await c.query(
      "SELECT id FROM media WHERE id=ANY($1::int[]) AND (station IS NULL OR station=$2) ORDER BY id FOR SHARE",
      [ids, station],
    );
    if (allowed.rowCount !== ids.length)
      throw new MediaError(
        "Select distinct, available images for this station.",
        409,
      );
  }
  await c.query("DELETE FROM item_media WHERE item=$1", [id]);
  if (ids.length)
    await c.query(
      "INSERT INTO item_media(item,media_id,position) SELECT $1,m.id,m.n FROM unnest($2::int[]) WITH ORDINALITY AS m(id,n)",
      [id, ids],
    );
}
