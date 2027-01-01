import {
  cropBox,
  reviewIssue,
  rightsOptions,
  shapes,
  type ImagePlan,
  type ImageReview,
} from "./image-plan";
import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import type { PoolClient } from "pg";
import { hosted } from "./hosting.mjs";
import { digest } from "./password.mjs";
import type { Media, Member } from "./desk";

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
const limit = hosted() ? 4 : 10;
const maxBytes = limit * 1024 * 1024;
const duplicate =
  "This image is already in the library. Select the existing image instead.";

async function encode(input: Buffer, mime: string) {
  const signature = input.toString("hex", 0, 12);
  const format = signature.startsWith("ffd8ff")
    ? "jpeg"
    : signature.startsWith("89504e470d0a1a0a")
      ? "png"
      : signature.startsWith("52494646") && signature.endsWith("57454250")
        ? "webp"
        : null;
  if (!format) throw new MediaError("Select a JPEG, PNG or WebP image.");
  if (mime !== "image/" + format)
    throw new MediaError("The declared file type does not match the image.");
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
    const prepared = source.rotate().resize({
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
        "The processed image exceeds " + limit + " MiB. Reduce the dimensions first.",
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
    throw new MediaError("Select one image up to " + limit + " MiB.", 413);
  const form = await req.formData().catch(() => null);
  if (!form || form.getAll("image").length !== 1)
    throw new MediaError("Choose a single image.");
  const file = form.get("image");
  if (!file || typeof file === "string" || !file.size || file.size > maxBytes)
    throw new MediaError("Select one image up to " + limit + " MiB.", 413);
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
  const { format, width, height, data, thumbnail } = await encode(
    input,
    file.type.toLowerCase(),
  );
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
      "SELECT uploader,filename,revision,crop_of,station FROM media WHERE id=$1 FOR UPDATE",
      [id],
    )
  ).rows[0];
  if (!image || image.revision !== input.revision)
    throw new MediaError("Image changed. Refresh the library.", 409);
  if (me.role !== "Admin" && (removing || image.uploader !== me.id))
    throw new MediaError("You cannot change this image.", 403);
  if (
    (
      await c.query(
        "SELECT 1 FROM item_media WHERE media_id=$1 UNION ALL SELECT 1 FROM media WHERE crop_of=$1 LIMIT 1",
        [id],
      )
    ).rowCount
  )
    throw new MediaError(
      "A saved post or crop uses this image. Its details and file are protected.",
      409,
    );
  if (removing) await c.query("DELETE FROM media WHERE id=$1", [id]);
  else {
    const f = metadata.parse(input);
    if (image.crop_of && image.station !== f.station)
      throw new MediaError("A crop keeps the station of its source.", 409);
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

export const mediaPlan = z.record(
  z.string().regex(/^[1-9][0-9]{0,9}$/),
  z
    .object({
      revision: assetId,
      alt: metadata.shape.alt,
      rights: z.enum(rightsOptions),
      credit: z.string().trim().max(200),
      crop: z
        .object({
          shape: z.enum(shapes),
          x: z.number().int().min(0).max(100),
          y: z.number().int().min(0).max(100),
        })
        .strict()
        .optional(),
    })
    .strict(),
);

type Source = Pick<
  Media,
  | "id"
  | "width"
  | "height"
  | "station"
  | "alt"
  | "caption"
  | "revision"
  | "format"
  | "bytes"
>;
async function cropCopy(
  c: PoolClient,
  source: Source,
  review: ImageReview,
  actor: number,
) {
  const box = cropBox(source, review.crop);
  if (box.width < 1 || box.height < 1)
    throw new MediaError("This image is too small for the selected crop.");
  if (box.width === source.width && box.height === source.height)
    return source.id;
  const original = (
    await c.query("SELECT image,image_hash FROM media WHERE id=$1", [source.id])
  ).rows[0];
  if (
    original.image.length !== source.bytes ||
    digest(original.image) !== original.image_hash
  )
    throw new MediaError("The source photo changed. Refresh the library.", 409);
  const picture = sharp(original.image, {
    limitInputPixels: 32000000,
    failOn: "warning",
  });
  const info = await picture.metadata();
  if (
    info.format !== source.format ||
    info.width !== source.width ||
    info.height !== source.height ||
    (info.pages ?? 1) !== 1
  )
    throw new MediaError("Photo type or dimensions have changed.", 409);
  const cropped = picture.extract(box);
  const data = await (
    source.format === "jpeg"
      ? cropped.jpeg({ quality: 90, mozjpeg: true })
      : source.format === "webp"
        ? cropped.webp({ quality: 90 })
        : cropped.png({ compressionLevel: 9 })
  ).toBuffer();
  if (data.length > maxBytes)
    throw new MediaError("Cropped photo exceeds " + limit + " MiB.", 413);
  const thumb = await sharp(data)
    .resize({
      width: 480,
      height: 480,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 80 })
    .toBuffer();
  const hash = digest(data);
  const name =
    "crop-" +
    source.id +
    "-" +
    box.width +
    "x" +
    box.height +
    "." +
    (source.format === "jpeg" ? "jpg" : source.format);
  const saved = await c.query(
    `INSERT INTO media(station,uploader,filename,caption,alt,format,width,height,bytes,original_hash,image_hash,image,thumbnail,crop_of,crop_rect)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,$13,$14)
     ON CONFLICT DO NOTHING RETURNING id`,
    [
      source.station,
      actor,
      name,
      source.caption,
      review.alt,
      source.format,
      box.width,
      box.height,
      data.length,
      hash,
      data,
      thumb,
      source.id,
      box,
    ],
  );
  if (saved.rowCount) return saved.rows[0].id as number;
  // Reuse only identical pixels from the exact same immutable source and station.
  const same = await c.query(
    `SELECT id FROM media WHERE image_hash=$1 AND crop_of=$2
      AND station IS NOT DISTINCT FROM $3 AND crop_rect=$4::jsonb FOR SHARE`,
    [hash, source.id, source.station, box],
  );
  if (!same.rowCount)
    throw new MediaError(
      "This crop duplicates an existing image. Choose a different area.",
      409,
    );
  return same.rows[0].id as number;
}

export async function setImages(
  c: PoolClient,
  id: number,
  kind: string,
  station: string,
  ids: number[],
  plan: ImagePlan | undefined,
  me: Member,
) {
  if (me.role === "Viewer") throw new MediaError("Read-only access.", 403);
  if (ids.length && kind !== "Post")
    throw new MediaError("Images can only be attached to posts.");
  if (
    plan &&
    (Object.keys(plan).length !== ids.length || ids.some((k) => !plan[k]))
  )
    throw new MediaError(
      "Match every image to its own review. Refresh the editor.",
      409,
    );
  const allowed = await c.query<Source>(
    `SELECT id,station,revision,alt,caption,format,width,height,bytes FROM media
     WHERE id=ANY($1::int[]) AND (station IS NULL OR station=$2) ORDER BY id FOR SHARE`,
    [ids, station],
  );
  if (allowed.rowCount !== ids.length)
    throw new MediaError(
      "Select distinct, available images for this station.",
      409,
    );
  const final = new Set<number>();
  await c.query("DELETE FROM item_media WHERE item=$1", [id]);
  for (const key of ids) {
    const source = allowed.rows.find((m) => m.id === key)!;
    const review = plan?.[key] ?? {
      revision: source.revision,
      alt: source.alt,
      rights: "Pending",
      credit: "",
    };
    if (
      review.revision !== source.revision ||
      source.width < 1 ||
      source.height < 1 ||
      source.width > 3200 ||
      source.height > 3200 ||
      source.bytes < 1 ||
      source.bytes > maxBytes
    )
      throw new MediaError(
        "Image changed. Refresh and review the latest copy.",
        409,
      );
    const mediaId = await cropCopy(c, source, review, me.id);
    if (final.has(mediaId))
      throw new MediaError("Select distinct images.", 409);
    final.add(mediaId);
    await c.query(
      "INSERT INTO item_media(item,media_id,position,version_alt,rights,credit) VALUES($1,$2,$3,$4,$5,$6)",
      [id, mediaId, final.size, review.alt, review.rights, review.credit],
    );
  }
}

export async function checkMediaReview(
  c: PoolClient,
  post: { id: number; station: string; body: string },
) {
  const { rows } = await c.query(
    `SELECT a.position,a.rights,a.credit,COALESCE(a.version_alt,m.alt) AS alt,m.station
     FROM item_media a JOIN media m ON m.id=a.media_id
     WHERE a.item=$1 ORDER BY a.position FOR SHARE OF a,m`,
    [post.id],
  );
  for (const r of rows) {
    if (r.station && r.station !== post.station)
      throw new MediaError("Check the image station.", 409);
    const issue = reviewIssue(r, post.body);
    if (issue) throw new MediaError("Image " + r.position + " · " + issue, 409);
  }
}
