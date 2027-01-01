// Offline physical backups for the trusted, private local launcher only.
// Never start an application, scheduler or listening database on a restore.
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {
  chmodSync,copyFileSync,constants,createReadStream,existsSync,lstatSync,mkdirSync,
  mkdtempSync,readFileSync,readdirSync,rmSync,statfsSync,writeFileSync,
} from "node:fs";
import {join} from "node:path";

function requireFolder(path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error("Expected a local directory without links.");
}
function privateFolder(path) {
  const folder = mkdtempSync(path);
  if (process.platform === "win32") {
    const bin = join(process.env.SystemRoot, "System32");
    const account = spawnSync(join(bin,"whoami.exe"), ["/user","/fo","csv","/nh"], {encoding:"utf8"});
    const sid = account.stdout?.match(/S-1-[0-9-]+/)?.[0];
    if (!sid || account.status !== 0 || spawnSync(join(bin,"icacls.exe"),
      [folder,"/inheritance:r","/grant:r","*"+sid+":(OI)(CI)F"],{stdio:"ignore"}).status !== 0)
      throw Error("Could not restrict backup access to this Windows user. Stopped before copying.");
  } else chmodSync(folder,0o700);
  return folder;
}
export function checkStopped(path) {
  requireFolder(path);
  for (const file of ["postmaster.pid","standby.signal","recovery.signal","backup_label"])
    if (existsSync(join(path,file))) throw Error("Use a cleanly stopped standalone database. Do not remove lock files.");
  requireFolder(join(path,"pg_tblspc"));
  if (readdirSync(join(path,"pg_tblspc")).length)
    throw Error("External tablespaces require a separate backup procedure.");
  for (const f of ["PG_VERSION","global/pg_control"]) {
    if (!lstatSync(join(path,f)).isFile()) throw Error("Incomplete local database.");
  }
}

// Include empty directories, relative paths and file sizes in the fingerprint.
export async function tree(path, dest) {
  const hash=createHash("sha256");
  let files=0, bytes=0;
  async function visit(src,rel,out) {
    if (out) mkdirSync(out,{mode:0o700});
    for (const name of readdirSync(src).sort()) {
      const from=join(src,name), key=rel+"/"+name, to=out && join(out,name);
      const stat=lstatSync(from);
      if (stat.isDirectory() && !stat.isSymbolicLink()) {
        hash.update(JSON.stringify(["d",key]));
        await visit(from,key,to);
      } else if (stat.isFile() && stat.nlink===1) {
        hash.update(JSON.stringify(["f",key,stat.size]));
        if (to) copyFileSync(from,to,constants.COPYFILE_EXCL);
        for await (const chunk of createReadStream(from)) hash.update(chunk);
        bytes+=stat.size;
        files++;
      } else throw Error("Links and special files are not supported. Nothing was overwritten.");
    }
  }
  requireFolder(path);
  await visit(path,"",dest);
  return {sha256:hash.digest("hex"),files,bytes};
}

const tables=["members","sessions","invites","auth_limits","items","events","stations","station_log",
  "campaigns","post_plans","media","item_media","facebook_connection","facebook_schedules",
  "facebook_author_reviews","facebook_moderation"];
// Newer modules are optional when checking a pre-upgrade installation.
// Only fixed, allowlisted identifiers can become SQL. No table contents leave the drill.
const extensions = ["instagram_connection", "x_connection", "reply_assist_usage",
  "tracker_links", "tracker_batches", "station_proof",
  "item_sources", "source_decisions", "campaign_stations", "campaign_topics", "campaign_comments", "reply_templates"];
const counts=Object.fromEntries(tables.map(t=>[t,"SELECT count(*) FROM public."+t]));
Object.assign(counts,{
  active:"SELECT count(*) FROM public.members WHERE active",
  admins:"SELECT count(*) FROM public.members WHERE active AND role='Admin'",
  reviewers:"SELECT count(*) FROM public.members WHERE role='Reviewer'",
  creators:"SELECT count(*) FROM public.members WHERE role='Creator'",
  viewers:"SELECT count(*) FROM public.members WHERE role='Viewer'",
  drafts:"SELECT count(*) FROM public.items WHERE state='Draft'",
  approved:"SELECT count(*) FROM public.items WHERE state='Approved'",
  unconfirmedSchedules:"SELECT count(*) FROM public.facebook_schedules WHERE status='Unconfirmed'",
  pending:"SELECT count(*) FROM public.facebook_schedules WHERE status='Scheduled'",
  uncertain:"SELECT count(*) FROM public.items WHERE facebook_delivery='Unconfirmed'",
  evidence:"SELECT count(*) FROM public.station_log WHERE evidence <> 'None'",
  imageBytes:"SELECT coalesce(sum(octet_length(image)),0) FROM public.media",
  invalidImages:"SELECT count(*) FROM public.media WHERE bytes<>octet_length(image) OR octet_length(thumbnail)=0 OR encode(sha256(image),'hex')<>image_hash",
  columns:"SELECT count(*) FROM information_schema.columns WHERE table_schema='public'",
  required:"SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND (table_name,column_name) IN (('item_media','version_alt'),('item_media','rights'),('item_media','credit'),('media','crop_of'),('media','crop_rect'),('items','comment_blocked'),('station_log','follow_up'),('members','access_version'))",
});
function summarySql(fields) {
  return "SELECT 'ANRVS30:' || encode(convert_to(json_build_object("+
    Object.entries(fields).map(([name,query])=>"'"+name+"',("+query+")").join(",")+
    ")::text,'UTF8'),'hex');\n";
}
const catalogSql = summarySql(Object.fromEntries(extensions.map(name =>
  [name, "SELECT to_regclass('public." + name + "') IS NOT NULL"])));

export function compare(expected, actual, version = 2) {
  const keys = Object.keys(counts);
  if (version === 2) {
    for (const name of extensions)
      if (Object.hasOwn(actual, name) || Object.hasOwn(expected, name)) keys.push(name);
  }
  return keys.filter(k=>!Number.isSafeInteger(actual[k]) || actual[k] < 0 || actual[k]!==expected[k]);
}

async function inspect(source, parent, postgres, fingerprint) {
  const scratch=privateFolder(join(parent,"drill-"));
  try {
    const db=join(scratch,"pgdata");
    const copy=await tree(source,db);
    if(copy.sha256!==fingerprint || (await tree(db)).sha256!==fingerprint)
      throw Error("Database files changed or the restore copy is incomplete.");
    // Use only a fresh, local configuration in the disposable copy.
    writeFileSync(join(db,"postgresql.conf"),"listen_addresses = ''\nshared_preload_libraries = ''\n");
    writeFileSync(join(db,"postgresql.auto.conf"),"");
    function readSummary(input) {
      const result=spawnSync(postgres,["--single","-D",db,"-c","default_transaction_read_only=on","postgres"],
        {cwd:scratch, input,encoding:"utf8",timeout:300000,windowsHide:true});
      const row=result.stdout?.match(/ANRVS30:([a-f0-9]+)"/);
      if(result.status!==0 || !row) throw Error("Offline SQL check failed. Check the installed PostgreSQL version and the Hub schema.");
      return JSON.parse(Buffer.from(row[1],"hex").toString("utf8"));
    }
    const installed = readSummary(catalogSql);
    const fields = {...counts};
    for (const name of extensions) {
      if (typeof installed[name] !== "boolean") throw Error("Incomplete table inventory.");
      if (installed[name]) fields[name] = "SELECT count(*) FROM public." + name;
    }
    const summary=readSummary(summarySql(fields));
    if(summary.required!==8 || summary.invalidImages!==0 || !summary.admins || compare(summary,summary).length)
      throw Error("Schema, administrator or media check failed. Keep the original database intact.");
    return summary;
  } finally {
    rmSync(scratch,{recursive:true,force:true,maxRetries:4,retryDelay:250});
  }
}

export async function backupCheck(base, postgres, name) {
  requireFolder(base);
  const dir=join(base,"backups");
  if (!existsSync(dir)) mkdirSync(dir,{mode:0o700});
  requireFolder(dir);
  if (name!==undefined && !/^hub-[0-9]{14}-[a-zA-Z0-9]{6}$/.test(name))
    throw Error("Supply a backup ID from the local backup report.");
  const started=new Date();
  const live=join(base,"pgdata");
  const stamp=started.toISOString().replace(/\D/g,"").slice(0,14);
  if (!name) checkStopped(live);
  const folder=name ? join(dir,name) : privateFolder(join(dir,"hub-"+stamp+"-"));
  requireFolder(folder);
  const backup=join(folder,"pgdata");
  const manifest=join(folder,"manifest.json");
  const backupId=folder.slice(dir.length+1);
  const report={backupId,started:started.toISOString(),result:"Failed",mismatches:[],
    rollback:"Leave live pgdata unchanged. Discard only the temporary drill copy. Check the last verified backup."};
  console.log("Local backup ID: "+backupId);
  try {
    let expected;
    if(name) {
      if(!lstatSync(manifest).isFile()) throw Error("Missing manifest.");
      expected=JSON.parse(readFileSync(manifest,"utf8"));
      checkStopped(backup);
    } else {
      const before=await tree(live);
      const disk=statfsSync(folder);
      if (disk.bavail * disk.bsize < 2 * before.bytes + 256 * 1024 * 1024)
        throw Error("Insufficient space for a backup and the disposable restore. Keep the original database intact.");
      checkStopped(live);
      const source=await tree(live,backup);
      if (source.sha256!==before.sha256) throw Error("Source files changed during the backup.");
      checkStopped(live);
      checkStopped(backup);
      if ((await tree(backup)).sha256!==source.sha256) throw Error("Backup file verification failed.");
      const snapshot=await inspect(live,folder,postgres,source.sha256);
      checkStopped(live);
      expected={version:2,...source,major:readFileSync(join(backup,"PG_VERSION"),"utf8").trim(),counts:snapshot};
      writeFileSync(manifest,JSON.stringify(expected,null,2),{flag:"wx",mode:0o600});
    }
    if ((await tree(backup)).sha256!==expected.sha256) {
      report.mismatches=["file fingerprint"];
      throw Error("Backup changed. Verification stopped.");
    }
    const disk=statfsSync(folder);
    if (disk.bavail * disk.bsize < expected.bytes + 256 * 1024 * 1024)
      throw Error("Insufficient space for a disposable restore.");
    const actual=await inspect(backup,folder,postgres,expected.sha256);
    report.counts=actual;
    const version = Object.hasOwn(expected, "version") ? expected.version : 1;
    if (version !== 1 && version !== 2) throw Error("Unsupported backup manifest version.");
    report.manifestVersion = version;
    if (version === 1) {
      report.note = "Legacy backup. Only original table counts can be compared.";
      console.log(report.note);
    }
    report.mismatches=compare(expected.counts,actual,version);
    if(report.mismatches.length) throw Error("Count mismatch. See the private check report.");
    report.result="Passed";
  } finally {
    report.finished=new Date().toISOString();
    report.durationMs=Date.now()-started.getTime();
    const filename="check-"+Date.now()+".json";
    writeFileSync(join(folder,filename),JSON.stringify(report,null,2),{flag:"wx",mode:0o600});
    console.log("Private result: backups/"+backupId+"/"+filename);
    if (report.result==="Passed")
      console.log("Offline restore passed. Schema, roles, station history, media, drafts and schedules match.");
  }
}
