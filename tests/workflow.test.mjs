import sharp from "sharp";
import { randomBytes } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { digest, random } from "../lib/password.mjs";
const base = process.env.HUB_URL,
  password = process.env.TEST_ADMIN_PASSWORD;
test(
  "local integration on disposable database",
  { skip: !base || !password },
  async (t) => {
    assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
    async function call(cookie, data, status = 200) {
      const response = await fetch(base + "/api/hub", {
        method: data ? "POST" : "GET",
        headers: { origin: base, "content-type": "application/json", cookie },
        body: data ? JSON.stringify(data) : undefined,
      });
      const result = await response.json();
      assert.equal(
        response.status,
        status,
        (data?.action || "GET") + " " + (result.error || ""),
      );
      return {
        ...result,
        cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
      };
    }
    await call("", null, 401);
    const admin = (await call("", { action: "login", name: "admin", password }))
      .cookie;
    let reviewer, creator, viewer;
    async function member(role) {
      const { code } = await call(admin, { action: "invite", role });
      const data = {
        action: "join",
        name: "m" + random().slice(0, 10),
        password: random(),
        code,
      };
      const user = await call("", data);
      await call("", data, 400);
      return user.cookie;
    }
    await t.test("single-use invitations", async () => {
      reviewer = await member("Reviewer");
      creator = await member("Creator");
      viewer = await member("Viewer");
      await call(reviewer, { action: "invite", role: "Reviewer" }, 403);
    });
    await t.test(
      "Tracker import is admin-only, selective, repeatable and reversible without creating social items",
      async () => {
        const header = "external_id,station_code,record_type,title,document_date,source_url,updated_at";
        const unique = "R-" + random().slice(0, 10);
        const row = (suffix, version = 1, code = "TD") =>
          [
            unique + suffix,
            code,
            "Issue",
            "Lighting " + version,
            "2020-01-01",
            "https://example.org/" + version,
            "2020-01-0" + version + "T09:00:00+05:30",
          ].join(",");
        const file = (...lines) => [header, ...lines].join("\r\n");
        const preview = (csv) => call(admin, { action: "trackerPreview", csv });
        const write = (csv, p, rows) => ({
          action: "trackerImport",
          csv,
          stamp: p.stamp,
          rows,
          confirm: true,
        });
        const undo = (batch) => ({ action: "trackerUndo", batch, confirm: true });
        const csv = file(row("a"), row("b"), row("c", 1, "NO00"), row("d"), row("d", 2));
        const initial = await call(admin);
        for (const cookie of [reviewer, creator, viewer]) {
          for (const action of ["trackerPreview", "trackerImport", "trackerUndo", "trackerHistory"])
            await call(cookie, { action }, 403);
        }
        const first = await preview(csv);
        assert.deepEqual(
          first.rows.map((r) => r.status),
          ["New", "New", "Invalid", "Conflict", "Conflict"],
        );
        assert.deepEqual((await call(admin)).log, initial.log);
        await call(admin, write(csv, first, [1, 3]), 409);
        await call(admin, write(csv, first, [1, 1]), 409);
        await call(admin, { ...write(csv, first, [1]), confirm: false }, 400);
        assert.deepEqual((await call(admin)).log, initial.log);
        const imported = await call(admin, write(csv, first, [1, 2]));
        assert.equal(imported.created, 2);
        assert.equal(imported.skipped, 3);
        await call(admin, write(csv, first, [1, 2]), 409);
        const next = await preview(csv);
        assert.equal(next.rows.filter((r) => r.status === "New").length, 0);
        assert.equal(next.rows[0].status, "Duplicate");
        const record = (await call(admin)).log.find((r) => r.tracker?.id === unique + "b");
        assert.equal(record.tracker.batch, imported.batch);
        assert.equal(record.tracker.url, "https://example.org/1");
        assert.equal(record.source_checked, false);
        assert.equal(record.evidence, "None");
        const corrected = file(row("b", 2));
        const stale = await preview(corrected);
        const edit = {
          action: "editTopic",
          topic: record.topic,
          station: record.station,
          revision: 1,
          kind: "Issue",
          title: "Local title",
          status: "Following up",
          notes: "Keep this internal note",
          proof: { issuer:"Division",page_ref:"Section A",excerpt:"Source text",claim_type:"Other",
            original_post:"",correction_url:"",resolution_proof:"",issue_owner:initial.me.id },
          source: "https://example.org/manual",
          evidence: "RTI reply",
          reference: "Manual",
          document_date: "2020-01-01",
          source_checked: true,
          follow_up: "2029-02-01",
        };
        await call(admin, edit);
        await call(reviewer, {action:"reviewSource",topic:record.topic,station:record.station,
          revision:2,confirm:true});
        await call(admin, write(corrected, stale, [1]), 409);
        await call(admin, undo(imported.batch), 409);
        assert.ok((await call(admin)).log.some((r) => r.tracker?.id === unique + "a"));
        const revised = await preview(corrected);
        assert.equal(revised.rows[0].status, "Conflict");
        assert.equal(revised.rows[0].localTitle, edit.title);
        assert.equal(revised.rows[0].eligible, true);
        const correction = await call(admin, write(corrected, revised, [1]));
        assert.equal(correction.revised, 1);
        const versions = async () =>
          (await call(admin)).log
            .filter((r) => r.topic === record.topic)
            .sort((a, b) => b.revision - a.revision);
        const [v3, v2] = await versions();
        assert.equal(v3.tracker.url, "https://example.org/2");
        assert.equal(v3.notes, edit.notes);
        assert.equal(v2.proof.reviewer, (await call(reviewer)).me.id);
        assert.equal(v3.proof.issue_owner, initial.me.id);
        assert.equal(v3.proof.reviewer, null);
        assert.equal(v3.follow_up, edit.follow_up);
        assert.equal(v3.source, edit.source);
        assert.equal(v3.source_checked, false);
        assert.equal(v2.source_checked, true);
        await call(admin, undo(correction.batch));
        await call(admin, undo(correction.batch), 409);
        const restored = await versions();
        assert.deepEqual(
          restored.map((r) => r.revision),
          [4, 3, 2, 1],
        );
        assert.equal(restored[0].title, edit.title);
        assert.equal(restored[0].proof.excerpt, edit.proof.excerpt);
        assert.equal(restored[0].proof.reviewed_at, null);
        assert.equal(restored[0].source_checked, false);
        assert.equal((await preview(csv)).rows[1].status, "Duplicate");
        const single = file(row("z"));
        const trial = await preview(single);
        const batch = (await call(admin, write(single, trial, [1]))).batch;
        const added = (await call(admin)).log.find((r) => r.tracker?.id === unique + "z");
        await call(admin, undo(batch));
        await call(admin, { ...edit, topic: added.topic, revision: 2 }, 409);
        const archived = await call(admin);
        assert.ok(!archived.log.some((r) => r.topic === added.topic));
        assert.deepEqual(archived.items, initial.items);
        assert.deepEqual(archived.schedules, initial.schedules);
        assert.ok(
          (await call(admin, { action: "trackerHistory" })).batches.find((b) => b.id === batch)
            .rolled_back_at,
        );
        const again = await preview(single);
        assert.equal(again.rows[0].status, "Conflict");
        assert.equal(again.rows[0].eligible, true);
        const reopened = await call(admin, write(single, again, [1]));
        assert.equal(reopened.revised, 1);
        assert.deepEqual(
          (await call(admin)).log.filter((r) => r.topic === added.topic).map((r) => r.revision),
          [3, 2, 1],
        );
        await call(admin, undo(reopened.batch));
        assert.ok(!(await call(admin)).log.some((r) => r.topic === added.topic));
      },
    );
    await t.test("station proof is revision-bound and independent of an editor's source check", async () => {
      const owner = (await call(creator)).me.id;
      const rv = (await call(reviewer)).me.id;
      const readOnly = (await call(viewer)).me.id;
      const proof = {
        issuer: "Example division", page_ref: "Page 3", excerpt: "प्लेटफॉर्म पर रोशनी की व्यवस्था की गई।",
        claim_type: "Railway response", issue_owner: owner,
        original_post: "https://example.org/post", correction_url: "https://example.org/correction",
        resolution_proof: "https://example.org/proof",
      };
      const add = {
        action: "addTopic", station: "Tanda", kind: "Issue", status: "Resolved",
        title: "Lighting", notes: "Internal", source: "", reference: "R/1",
        document_date: "2020-02-01", evidence: "RTI reply", source_checked: true, proof,
      };
      const initial = await call(admin);
      assert.equal(initial.proofReady, true);
      for (const invalid of [
        {issue_owner:readOnly},{issue_owner:9999999},{correction_url:""},
        {correction_url:proof.original_post},{original_post:"javascript:bad"},
        {resolution_proof:"http://example.org"},{resolution_proof:"https://u:p@example.org"},
        {claim_type:"Auto approved"},{reviewer:rv},{reviewed_at:"2026-01-01"},
      ]) await call(admin,{...add,proof:{...proof,...invalid}},400);
      await call(admin,{...add,status:"Reported"},400);
      await call(admin,{...add,kind:"Project",status:"Sanctioned",
        proof:{...proof,claim_type:"Survey",issue_owner:null,resolution_proof:""}},400);
      assert.deepEqual((await call(admin)).log,initial.log);
      const {topic}=await call(admin,add);
      const read=async()=>(await call(admin)).log.filter(e=>e.topic===topic).sort((a,b)=>b.revision-a.revision);
      const request={action:"reviewSource",topic,station:add.station,revision:1,confirm:true};
      for(const cookie of [admin,creator,viewer])await call(cookie,request,403);
      await call(reviewer,{...request,confirm:false},400);
      await call(reviewer,{...request,station:"Malipur"},409);
      await call(reviewer,{...request,reviewer:owner},400);
      const attempts=await Promise.all([1,2].map(()=>fetch(base+"/api/hub",{
        method:"POST",headers:{origin:base,"content-type":"application/json",cookie:reviewer},body:JSON.stringify(request),
      })));
      assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
      const [first]=await read();
      assert.equal(first.proof.reviewer,rv);
      assert.ok(Date.parse(first.proof.reviewed_at)>=Date.parse(first.updated));
      assert.equal(first.proof.excerpt,proof.excerpt);
      const edit={...add,action:"editTopic",topic,revision:1};
      await call(admin,{...edit,proof:undefined},409);
      await call(reviewer,edit);
      await call(reviewer,request,409);
      await call(reviewer,{...request,revision:2},403);
      await call(admin,{...request,revision:2},403);
      await call(admin,{...edit,revision:2,proof:{...proof,page_ref:""}});
      await call(reviewer,{...request,revision:3},409);
      const [third,second,old]=await read();
      assert.equal(third.proof.reviewed_at,null);
      assert.equal(second.proof.reviewer,null);
      assert.equal(old.proof.reviewer,rv);
      assert.equal(third.proof.resolution_proof,proof.resolution_proof);
      assert.deepEqual((await call(admin)).items,initial.items);
    });
    const retention = (cookie, days="30") => fetch(base+"/api/hub?retentionDays="+days, {headers:{cookie}});
    await t.test("retention is an admin-only, aggregate, uncached dry run", async () => {
      assert.equal((await retention("")).status,401);
      for (const cookie of [creator,viewer,reviewer])
        assert.equal((await retention(cookie)).status,403);
      for (const invalid of ["","0","-1","1.5","36501","30&retentionDays=1"])
        assert.equal((await retention(admin,invalid)).status,400);
      const response=await retention(admin);
      assert.equal(response.status,200);
      assert.match(response.headers.get("cache-control"),/no-store/);
      const result=await response.json();
      assert.deepEqual(Object.keys(result).sort(),["bytes","cutoff","history","images","invites","open","sessions","unresolved"]);
    });
    await t.test("reply assistance is off by default and cannot be enabled in a browser request", async () => {
      const request = { action: "replyAssist", mode: "sample" };
      await call("", request, 401);
      await call(viewer, request, 403);
      assert.equal((await call(admin)).replyAssistance, "off");
      await call(admin, request, 403);
      await call(creator, { ...request, mode: "ollama" }, 403);
    });
    await t.test("X defaults to manual mode and cannot be activated or used to publish by a client", async () => {
      const status = cookie => fetch(base + "/api/hub?xAccount=1", { headers: { cookie } });
      assert.equal((await status("")).status, 401);
      for (const member of [reviewer, creator, viewer]) {
        assert.equal((await status(member)).status, 403);
        await call(member, { action: "xPreview", mode: "off", revision: 1 }, 403);
      }
      const response = await status(admin);
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.deepEqual(await response.json(), { mode: "off", revision: 1, pending: null, snapshot: null });
      await call(admin, { action: "xPreview", mode: "off", revision: 1, acceptCost: true }, 403);
      await call(admin, { action: "xPreview", mode: "live", revision: 1 }, 409);
      await call(admin, { action: "xPublish", mode: "off", revision: 1 }, 400);
    });
    await t.test("Instagram reads require admin access, stay off by default and never accept a publish action",async()=>{
      const status=(cookie,section="1")=>fetch(base+"/api/hub?instagram="+section,{headers:{cookie}});
      assert.equal((await status("")).status,401);
      for(const cookie of [viewer,creator,reviewer]) {
        assert.equal((await status(cookie)).status,403);
        for (const section of ["inbox","report","revision"]) {
          assert.equal((await status(cookie,section)).status,403);
        }
        for (const action of ["instagramFind","instagramOlder","instagramBatch"]) {
          await call(cookie,{action,revision:1,mode:"off"},403);
        }
      }
      const result=await status(admin);
      assert.match(result.headers.get("cache-control"),/no-store/);
      assert.deepEqual(await result.json(),{mode:"off",revision:1,snapshot:null});
      assert.deepEqual(await (await status(admin,"report")).json(), {ig:null, posts:null, accounts:[]});
      assert.deepEqual(await (await status(admin,"revision")).json(), {mode:"off",revision:1});
      await call(admin,{action:"instagramFind",revision:1,mode:"off"},403);
      await call(admin,{action:"instagramPublish",revision:1,mode:"off"},400);
      await call(admin,{action:"instagramFind",revision:1,mode:"sample"},409);
    });
    await t.test("Page status is visible to teammates and management is admin-only", async () => {
      const state = (await call(viewer)).facebook;
      assert.equal(state.status, "Disconnected");
      assert.equal(state.secret, undefined);
      assert.equal(state.profile_match, undefined);
      assert.equal(state.page_id, null);
      assert.equal(state.post_grant, null);
      assert.equal(state.insights_grant, null);
      assert.equal(state.analytics, undefined);
      assert.equal(state.synced, null);
      assert.equal(state.feed, undefined);
      assert.equal(state.comment_threads, undefined);
      const commentsURL = base + "/api/hub?facebookThread=1_2&revision=" + state.revision;
      assert.equal((await fetch(commentsURL)).status, 401);
      assert.equal((await fetch(commentsURL, {headers: {cookie:creator}})).status, 409);
      const analyticsURL = base + "/api/hub?facebookAnalytics=" + state.revision;
      assert.equal((await fetch(analyticsURL)).status, 401);
      assert.equal((await fetch(analyticsURL, { headers: { cookie: viewer } })).status, 409);
      await call(admin, { action: "facebookAnalytics", pageId: "1", revision: state.revision }, 409);
      const feedURL = base + "/api/hub?facebookFeed=" + state.revision;
      assert.equal((await fetch(feedURL)).status, 401);
      assert.equal((await fetch(feedURL, {headers: { cookie: viewer }})).status, 409);
      await call(admin, { action: "facebookSync", pageId: "1", revision: state.revision }, 409);
      for (const member of [viewer, creator, reviewer]) {
        for (const action of ["facebookLinkProfile", "facebookUnlinkProfile", "facebookFind", "facebookFindById", "facebookConnectById", "facebookConnect", "facebookCheck", "facebookSync", "facebookAnalytics", "facebookClassify", "facebookComments", "facebookCheckReply", "facebookCheckBatch", "facebookReadReplies", "facebookSendReply", "facebookPublishPost", "facebookDisconnect"])
          await call(member, { action }, 403);
      }
      await call(admin, { action: "facebookCheck", pageId: "1", revision: state.revision }, 409);
    });
    const draft = {
      kind: "Reply",
      category: "Official update",
      title: "QA example",
      body: "Test response",
      incoming: "Query",
      station: "Tanda",
      platform: "Facebook",
      source: "",
    };
    await t.test("an unverified comment cannot be linked to a team draft", async () => {
      const linked = { ...draft, facebook_comment: "1:1_2:2_3" };
      await call(creator, { action: "create", draft: linked }, 409);
      await call(creator, { action: "create", draft: { ...linked, platform:"X" } }, 400);
      await call(creator, { action: "create", draft: { ...linked, kind:"Post" } }, 400);
      await call(viewer, { action: "create", draft: linked }, 403);
    });
    await t.test("batch replies reject readers, unverified targets and forged publishing states",async()=>{
      const cmd={action:"facebookDraftBatch",pageId:"1",revision:1,target:"Draft"};
      const stamp="2026-12-30T03:00:00.000Z";
      const row={key:"1:1_2:2_3",synced:stamp,checked:stamp,assignmentVersion:0,body:"Test",reviewed:false,station:"Tanda"};
      const batch={...cmd,entries:[row]};
      await call(viewer,batch,403);
      await call(creator,batch,409);
      await call(creator,{...batch,target:"In review"},400);
      await call(creator,{...batch,target:"Approved"},400);
      await call(admin,{...batch,target:"Shared"},400);
      await call(admin,{...cmd,entries:[row,row]},400);
      await call(admin,{...cmd,entries:[{...row,incoming:"injected"}]},400);
      await call(admin,{...cmd,entries:[{...row,body:"x".repeat(1201)}]},400);
      await call(admin,{...cmd,entries:[]},400);
    });
    await t.test("moderation rejects read-only roles, stale comments and forged decisions", async () => {
      const cmd = {
        action: "facebookModerate", pageId: "1", revision: 1, postId: "1_2",
        commentId: "2_3", version: 0, synced: new Date().toISOString(),
        decisionVersion: 0, decision: "Ignore",
      };
      await call(creator, cmd, 403);
      await call(viewer, cmd, 403);
      await call(reviewer, cmd, 409);
      await call(admin, { ...cmd, decision: "Delete" }, 400);
      await call(admin, { ...cmd, actor: 99 }, 400);
    });
    // Opt in only on a disposable, disconnected local test hub. The outside
    // HTTP requests must see committed fixtures, so a DB rollback is insufficient.
    if (process.env.ANRVS_TEST_MODERATION === "1") {
      await t.test("media pages at 1, 25 and 1000 tied uploads remain complete in both directions",async t=>{
        const { default: pg } = await import("pg");
        const connectionString = process.env.DATABASE_URL;
        assert.match(new URL(connectionString).hostname,/^(127\.0\.0\.1|localhost)$/);
        const db = new pg.Client({connectionString});
        await db.connect();
        const token = random(), ids = [], owner = (await call(admin)).me.id;
        t.after(async()=>{
          try { await db.query("DELETE FROM media WHERE id=ANY($1::int[])",[ids]); }
          finally { await db.end(); }
        });
        const page = async (i,suffix="",status=200,cookie=viewer) => {
          const url = base + "/api/hub?mediaPage=" + i + "&q=" + token + suffix;
          const response = await fetch(url,{headers:{cookie}});
          assert.equal(response.status,status);
          return response.json();
        };
        await page(1,"",401,"");
        await page(0,"",400);
        await page(1,"&usage=invalid",400);
        await page(1,"&exclude=1&exclude=2&exclude=3&exclude=4&exclude=5",400);
        const before = (await call(viewer)).mediaStats;
        for (const total of [1,25,1000]) {
          const added = await db.query(`INSERT INTO media(station,uploader,filename,caption,alt,format,width,height,bytes,
            original_hash,image_hash,image,thumbnail,uploaded)
            SELECT CASE WHEN n%2=0 THEN 'Tanda' ELSE NULL END,$1,$2 || n::text,'टांडा','Alt','png',
              1,1,1,$2 || n::text,$2 || n::text,'x','y','2024-01-01'
            FROM generate_series($3::int,$4::int) n RETURNING id`,[owner,token,ids.length+1,total]);
          ids.push(...added.rows.map(r=>r.id));
          const expected = [...ids].sort((a,b)=>b-a);
          const pages = Math.ceil(total/12);
          for (const reverse of [false,true]) {
            const all = [];
            for(let i=1;i<=pages;i++) {
              const data = await page(reverse ? pages-i+1 : i);
              assert.equal(data.total,total);
              assert.ok(data.rows.length<=12);
              assert.equal(data.rows[0].image,undefined);
              assert.equal(data.rows[0].image_hash,undefined);
              const part = data.rows.map(r=>r.id);
              if (reverse) all.unshift(...part); else all.push(...part);
            }
            assert.deepEqual(all,expected);
          }
        }
        const desk = await call(viewer);
        assert.equal(desk.mediaStats.total,before.total+1000);
        assert.equal(desk.mediaStats.bytes,before.bytes+1000);
        assert.ok(desk.mediaStats.stations.includes("Tanda"));
        assert.ok(desk.media.filter(m=>ids.includes(m.id)).length<=12);
        assert.equal((await page(1,"&station=Tanda&usage=free&author="+owner)).total,500);
        assert.equal((await page(1,"&forPost=Malipur&exclude="+ids[0])).total,499);
        assert.equal((await page(1,"&usage=used")).total,0);
        assert.equal((await page(1,"&station=*")).total,500);
        assert.equal((await page(9999)).page,84);
        const retained = await fetch(base+"/api/hub?keepImage="+ids[0],{headers:{cookie:viewer}});
        assert.ok((await retained.json()).media.some(m=>m.id===ids[0]));
      });
      await t.test("monthly reservations respect both caps and reset with the IST month", async t => {
        const { default: pg } = await import("pg");
        const { reserve } = await import("../lib/reply-assist.ts");
        const connectionString = process.env.DATABASE_URL;
        assert.match(new URL(connectionString).hostname, /^(127\.0\.0\.1|localhost)$/);
        const client = new pg.Client({ connectionString });
        await client.connect();
        t.after(() => client.end());
        await client.query("CREATE TEMP TABLE reply_assist_usage (LIKE public.reply_assist_usage INCLUDING ALL)");
        const limits = { perRequest: 6, monthly: 13, maxCalls: 3 };
        const use = (month, options = limits) => reserve(client, options, month);
        assert.deepEqual(await use("2026-12"), { calls: 1, remaining: 1 });
        assert.deepEqual(await use("2026-12"), { calls: 2, remaining: 0 });
        await assert.rejects(use("2026-12"), { status: 429 });
        assert.equal((await use("2027-01")).calls, 1);
        await assert.rejects(use("2027-01", { ...limits, maxCalls: 1 }), { status: 429 });
        const usage = await client.query("SELECT * FROM reply_assist_usage ORDER BY month");
        assert.deepEqual(usage.rows, [
          { month: "2026-12", calls: 2, reserved_paise: 12 },
          { month: "2027-01", calls: 1, reserved_paise: 6 },
        ]);
      });
      await t.test("expired sessions fail and a dry run preserves stale sessions and protected images", async t => {
        const {default:pg}=await import("pg");
        const connectionString=process.env.DATABASE_URL;
        assert.match(new URL(connectionString).hostname,/^(127\.0\.0\.1|localhost)$/);
        const db=new pg.Client({connectionString});
        await db.connect();
        const token=random(), owner=(await call(admin)).me.id;
        const ids=[];
        t.after(async()=>{
          try {
            await db.query("DELETE FROM sessions WHERE token=$1",[digest(token)]);
            await db.query("DELETE FROM media WHERE id=ANY($1::int[])",[ids]);
          } finally { await db.end(); }
        });
        const initial=await (await retention(admin)).json();
        await db.query("INSERT INTO sessions(token,member,expires) VALUES($1,$2,now()-interval '40 days')",[digest(token),owner]);
        await call("hub_session="+token,null,401);
        for (const station of [null,"Tanda"]) {
          const image=randomBytes(24);
          const row=await db.query(`INSERT INTO media(station,uploader,filename,caption,alt,format,width,height,bytes,
            original_hash,image_hash,image,thumbnail,uploaded)
            VALUES($1,$2,'dry-run-test.png','','test','png',1,1,24,$3,$3,$4,$4,now()-interval '40 days') RETURNING id`,
            [station,owner,digest(image),image]);
          ids.push(row.rows[0].id);
        }
        for (let n=0;n<2;n++) {
          const result=await (await retention(admin)).json();
          assert.equal(result.sessions,initial.sessions+1);
          assert.equal(result.images,initial.images+1);
          assert.equal(Number(result.bytes),Number(initial.bytes)+24);
        }
        const topic="proof-"+random();
        try {
          await db.query("INSERT INTO station_log(topic,revision,station,author,actor,kind,title,status,notes,evidence,reference,source) VALUES($1,1,'Tanda',$2,$2,'Issue','Test','Reported','','None','','')",[topic,owner]);
          await db.query("INSERT INTO station_proof(topic,revision,issuer,page_ref,excerpt,claim_type,original_post,correction_url,resolution_proof) VALUES($1,1,'','','','Other','','',$2)",[topic,"https://example.org/?image="+ids[0]]);
          const protectedResult=await (await retention(admin)).json();
          assert.equal(protectedResult.images,initial.images);
          assert.equal(Number(protectedResult.bytes),Number(initial.bytes));
        } finally {
          await db.query("DELETE FROM station_proof WHERE topic=$1",[topic]);
          await db.query("DELETE FROM station_log WHERE topic=$1",[topic]);
        }
      });
      await t.test("local moderation persists across users, rolls back stale batches and retires approvals", async (t) => {
        const { default: pg } = await import("pg");
        const connectionString = process.env.DATABASE_URL;
        assert.match(new URL(connectionString).hostname, /^(127\.0\.0\.1|localhost)$/);
        const db = new pg.Client({ connectionString });
        await db.connect();
        t.after(async () => { await db.end(); });
        const synced = new Date().toISOString();
        const comments = ["23","24","25"].map(id => ({
          id, text: "Sample " + id, created: synced, arrival: 1, hidden: false,
          truncated: false, replyCheck: { checked: synced, complete: true, found: false },
        }));
        const pageId = "7001", postId = "7001_22";
        const fixture = await db.query(
          `UPDATE facebook_connection SET page_id=$1, name='Local fixture',
           status='Verified', secret=$2, feed=$3, comment_threads=$4, inbox_seq=1
           WHERE slot=1 AND status='Disconnected' AND revision=1 AND comment_threads='{}' AND feed='[]'
           RETURNING revision`,
          [pageId, Buffer.from("fixture"), JSON.stringify([{id:postId,text:"Sample"}]),
           JSON.stringify({[postId]:{comments,synced}})],
        );
        assert.equal(fixture.rowCount, 1);
        const key = (id) => [pageId, postId, id].join(":");
        const inbox = {pageId,postId,revision:1,synced,version:0};
        const cmd = {...inbox, action:"facebookModerate", decision:"Ignore", decisionVersion:0, commentId:"24"};
        await call(creator, {...inbox,action:"facebookAuthorReview",commentId:"24",
          profileVersion:0,reviewVersion:0,checked:true});
        const snapshot = async cookie => (await fetch(base+"/api/hub?facebookInbox=1",{headers:{cookie}})).json();
        const name = "Local links " + random().slice(0,8);
        await call(admin,{action:"addCampaign",name,starts:"2026-01-01",ends:"2027-01-01",goal:""});
        const campaign = (await call(admin)).campaigns.find(c => c.name === name).id;
        const link = {...inbox, action:"facebookCampaignLink",campaign,campaignRevision:1,commentId:"24",linked:true};
        await call(creator,link,403);
        await call(admin,{...link,pageId:"1234"},409);
        await call(admin,{...link,synced:"old"},409);
        await call(reviewer,link);
        assert.deepEqual((await snapshot(viewer)).campaignLinks,{[key("24")]:[campaign]});
        await call(admin,{...link,linked:false},409);
        await call(admin,{...link,linked:false,campaignRevision:2});
        assert.deepEqual((await snapshot(viewer)).campaignLinks,{});
        await call(admin,{...link,campaignRevision:3});
        assert.equal((await call(viewer)).unreadComments,3);
        const race = await Promise.all([admin, reviewer].map(cookie =>
          fetch(base + "/api/hub", {method:"POST",headers:{origin:base,"content-type":"application/json",cookie},body:JSON.stringify(cmd)})));
        assert.deepEqual(race.map(res=>res.status).sort(), [200,409]);
        assert.equal((await call(viewer)).unreadComments,2);
        assert.equal((await snapshot(viewer)).threads[postId].comments[1].moderation.action,"Ignore");
        assert.deepEqual((await snapshot(viewer)).campaignLinks,{});
        await call(admin,{...link,linked:false,campaignRevision:4,version:1},409);
        assert.deepEqual((await snapshot(reviewer)).reviews,{});
        assert.equal((await snapshot(creator)).reviews[postId+":24"].checked,true);
        const linked = (id) => ({...draft,category:"Feedback",facebook_comment:key(id),incoming:"Sample "+id});
        await call(creator,{action:"create",draft:linked("24")},409);
        const batch = {action:"facebookDraftBatch",pageId,revision:1,target:"Draft",
          entries:["23","24"].map(id=>({key:key(id),synced,checked:synced,
            assignmentVersion:0,station:"Tanda",body:"Test",reviewed:false}))};
        await call(creator,batch,409);
        assert.ok(!(await call(creator)).items.some(item=>item.facebook_comment===key("23")));
        const {id}=await call(creator,{action:"create",draft:linked("25")});
        await call(creator,{action:"submit",id,revision:1});
        await call(reviewer,{action:"approve",id,revision:2});
        await call(reviewer,{...cmd,commentId:"25"});
        await call(creator,{action:"submit",id,revision:4},409);
        await call(admin,{...cmd,commentId:"25",decision:"Restore",version:1,decisionVersion:1});
        const item=(await call(creator)).items.find(i=>i.id===id);
        assert.equal(item.state,"Draft");
        assert.equal(item.body,draft.body);
        assert.equal(item.comment_blocked,false);
        assert.equal(item.revision,5);
        await call(creator,{action:"submit",id,revision:5});
        await call(reviewer,{action:"approve",id,revision:6});
        const hide={...inbox,action:"facebookOwnComment",commentId:"25",version:2,hide:true};
        await call(admin,hide);
        const paused=(await call(creator)).items.find(i=>i.id===id);
        assert.equal(paused.comment_blocked,true);
        assert.equal(paused.state,"Draft");
        assert.equal(paused.body,draft.body);
        assert.equal(paused.revision,8);
        await call(creator,{action:"submit",id,revision:8},409);
        await call(admin,{...hide,hide:false,version:3});
        const restored=(await call(creator)).items.find(i=>i.id===id);
        assert.equal(restored.revision,9);
        assert.equal(restored.state,"Draft");
        assert.equal(restored.comment_blocked,false);
        assert.equal((await db.query("SELECT * FROM facebook_moderation WHERE page_id=$1",[pageId])).rowCount,3);
        await db.query(`UPDATE facebook_connection SET page_id=NULL,name=NULL,status='Disconnected',
          secret=NULL,feed='[]',comment_threads='{}',inbox_seq=0,revision=revision+1 WHERE page_id=$1`,[pageId]);
      });
    }
    await t.test("the post author can withdraw approval, with fresh review required", async () => {
      const { id } = await call(creator, {
        action: "create",
        draft: { ...draft, kind: "Post", category: "Demand", title: "Facebook post" },
      });
      await call(creator, { action: "submit", id, revision: 1 });
      await call(reviewer, { action: "approve", id, revision: 2 });
      const reopen = { action: "reopenPost", id, revision: 3 };
      await call(admin, reopen, 403);
      await call(creator, reopen);
      await call(creator, reopen, 409);
      const item = (await call(viewer)).items.find(i => i.id === id);
      assert.equal(item.state, "Draft");
      assert.equal(item.facebook_post_id, null);
      await call(creator, { action: "shared", id, revision: 4, link: "https://facebook.com/demo" }, 403);
      await call(creator, { action: "submit", id, revision: 4 });
      await call(creator, { action: "approve", id, revision: 5 }, 403);
      await call(admin, { action: "approve", id, revision: 5 });
      await call(creator, { action: "shared", id, revision: 6, link: "https://facebook.com/demo" });
      await call(creator, { ...reopen, revision: 7 }, 403);
    });
    const sample = {
      action: "addStation",
      name: "Test " + random().slice(0, 10),
      hindi: "परीक्षण",
      code:
        "Q" +
        random()
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 7),
    };
    let station;
    await t.test(
      "admin-only directory, uniqueness, station identity and stale edits",
      async () => {
        for (const cookie of [reviewer, creator, viewer])
          await call(cookie, sample, 403);
        await call(admin, { ...sample, code: "!" }, 400);
        await call(admin, { ...sample, code: "td" }, 409);
        await call(admin, { ...sample, name: "  tAnda  " }, 409);
        station = (await call(admin, sample)).stationKey;
        const overview = await call(viewer);
        const row = overview.directory.find((s) => s.station === station);
        assert.equal(row.code, sample.code.toUpperCase());
        assert.equal(row.revision, 1);
        await call(
          creator,
          { action: "create", draft: { ...draft, station: "bogus" } },
          400,
        );
        const post = await call(creator, {
          action: "create",
          draft: { ...draft, station, kind: "Post" },
        });
        const reply = await call(creator, {
          action: "create",
          draft: { ...draft, station },
        });
        const rename = {
          ...row,
          action: "editStation",
          name: sample.name + " Road",
        };
        await call(reviewer, rename, 403);
        await call(admin, rename);
        await call(admin, rename, 409);
        const after = await call(creator);
        assert.equal(
          after.directory.find((s) => s.station === station).name,
          rename.name,
        );
        for (const item of [post, reply]) {
          const linked = after.items.find((i) => i.id === item.id);
          assert.equal(linked.station, station);
          assert.equal(linked.body, draft.body);
        }
      },
    );
    await t.test(
      "project evidence, record permissions and preserved version history",
      async () => {
        const data = {
          action: "addTopic",
          station,
          kind: "Project",
          title: "पेयजल",
          notes: "Internal",
          status: "Proposed",
          evidence: "None",
          source: "",
          document_date: null,
          reference: "",
        };
        await call(viewer, data, 403);
        await call(creator, { ...data, status: "Sanctioned" }, 400);
        await call(creator, { ...data, status: "Resolved" }, 400);
        await call(creator, { ...data, station: "missing" }, 400);
        await call(creator, { ...data, follow_up: "2027-02-29" }, 400);
        await call(creator, { ...data, source_checked: true }, 400);
        const { topic } = await call(creator, { ...data, follow_up: "2027-01-02" });
        const edit = {
          ...data,
          topic,
          action: "editTopic",
          revision: 1,
          status: "In progress",
          evidence: "RTI reply",
          document_date: "2026-01-02",
          reference: "AB/12",
          source_checked: true,
          follow_up: "2027-01-05",
        };
        await call(creator, { ...edit, reference: "" }, 400);
        await call(creator, { ...edit, document_date: "9999-12-31" }, 400);
        await call(creator, { ...edit, document_date: "2026-02-30" }, 400);
        await call(creator, { ...edit, source: "javascript:bad" }, 400);
        await call(creator, { ...edit, station: "Tanda" }, 409);
        await call(viewer, edit, 403);
        await call(reviewer, edit);
        await call(creator, edit, 409);
        const next = {
          ...edit,
          revision: 2,
          evidence: "Official notice",
          source: "https://example.org/status",
          status: "Completed",
          source_checked: false,
        };
        const result = await Promise.all(
          [admin, creator].map((cookie) =>
            fetch(base + "/api/hub", {
              method: "POST",
              headers: {
                origin: base,
                "content-type": "application/json",
                cookie,
              },
              body: JSON.stringify(next),
            }),
          ),
        );
        assert.deepEqual(result.map((r) => r.status).sort(), [200, 409]);
        const versions = (await call(viewer)).log
          .filter((e) => e.topic === topic)
          .sort((a, b) => b.revision - a.revision);
        assert.equal(versions.length, 3);
        assert.equal(versions[1].document_date, edit.document_date);
        assert.equal(versions[1].reference, "AB/12");
        assert.deepEqual(versions.map((v) => v.follow_up), [null, "2027-01-05", "2027-01-02"]);
        assert.deepEqual(versions.map((v) => v.source_checked), [false, true, false]);
        assert.equal(versions[0].source, next.source);
        assert.equal(versions[2].status, "Proposed");
        for (const [kind, status] of [
          ["Issue", "Reported"],
          ["Demand", "Submitted"],
        ]) {
          const entry = await call(admin, { ...data, kind, status });
          const change = {
            ...data,
            kind,
            status,
            action: "editTopic",
            topic: entry.topic,
            revision: 1,
          };
          await call(creator, change, 403);
          await call(reviewer, { ...change, notes: "Reviewed" });
        }
      },
    );
    await t.test(
      "only admins can remove empty custom stations at the current revision",
      async () => {
        const remove = (key, revision = 1) => ({
          action: "deleteStation",
          station: key,
          revision,
        });
        const createTemp = async () => {
          const input = {
            ...sample,
            code:
              "D" +
              random()
                .replace(/[^a-zA-Z0-9]/g, "")
                .slice(0, 7),
            name: "Temporary " + random().slice(0, 10),
          };
          const { stationKey } = await call(admin, input);
          return { input, key: stationKey };
        };
        const temp = await createTemp();
        for (const cookie of [viewer, creator, reviewer])
          await call(cookie, remove(temp.key), 403);
        for (const key of [
          "Tanda",
          "Akbarpur Junction",
          "Surapur",
          "Jafarganj",
          "Katehari",
          "Malipur",
        ]) {
          const denied = await call(admin, remove(key), 409);
          assert.match(denied.error, /Built-in/);
        }
        await call(admin, {
          ...temp.input,
          action: "editStation",
          name: temp.input.name + " Road",
          station: temp.key,
          revision: 1,
        });
        await call(admin, remove(temp.key), 409);
        await call(admin, remove(temp.key, 2));
        await call(admin, remove(temp.key, 2), 409);
        const after = await call(viewer);
        assert.equal(
          after.directory.some((s) => s.station === temp.key),
          false,
        );
        assert.ok(
          after.events.some((e) =>
            e.action.includes("deleted station " + temp.input.name + " Road"),
          ),
        );
        await call(
          creator,
          { action: "create", draft: { ...draft, station: temp.key } },
          400,
        );
        const reused = await call(admin, temp.input);
        assert.notEqual(reused.stationKey, temp.key);
        await call(admin, remove(reused.stationKey));

        for (const kind of ["Post", "Reply", "Issue"]) {
          const { key } = await createTemp();
          if (kind === "Issue")
            await call(creator, {
              action: "addTopic",
              kind,
              station: key,
              title: "Check",
              notes: "Preserve me",
              status: "Reported",
              evidence: "None",
              source: "",
              reference: "",
              document_date: null,
            });
          else
            await call(creator, {
              action: "create",
              draft: { ...draft, kind, station: key },
            });
          const denied = await call(admin, remove(key), 409);
          assert.match(denied.error, /linked/);
          const snapshot = await call(viewer);
          assert.ok(snapshot.directory.some((s) => s.station === key));
          const list = kind === "Issue" ? snapshot.log : snapshot.items;
          assert.ok(
            list.some((row) => row.station === key && row.kind === kind),
          );
        }
      },
    );
    await t.test(
      "calendar roles, campaign dates, assignments and manual sharing",
      async () => {
        const campaign = {
          action: "addCampaign",
          name: "Plan " + random().slice(0, 10),
          goal: "Check status",
          starts: "2026-12-30",
          ends: "2027-01-05",
        };
        await call(viewer, campaign, 403);
        await call(creator, campaign, 403);
        await call(admin, { ...campaign, ends: "2026-12-29" }, 400);
        await call(reviewer, campaign);
        await call(admin, campaign, 409);
        const snapshot = await call(viewer);
        const c = snapshot.campaigns.find((c) => c.name === campaign.name);
        assert.equal(c.starts, campaign.starts);
        const member = (await call(creator)).me.id;
        const post = {
          ...draft,
          kind: "Post",
          category: "Question",
          platform: "X",
          title: campaign.name,
        };
        const { id } = await call(creator, { action: "create", draft: post });
        const plan = {
          action: "planPost",
          id,
          revision: 1,
          day: campaign.starts,
          time: "00:01",
          campaign: c.id,
          assignee: member,
        };
        const getItem = async () =>
          (await call(viewer)).items.find((i) => i.id === id);
        await call(viewer, plan, 403);
        await call(
          creator,
          { ...plan, assignee: (await call(reviewer)).me.id },
          403,
        );
        await call(admin, { ...plan, assignee: snapshot.me.id }, 400);
        await call(creator, { ...plan, day: "2027-01-06" }, 400);
        await call(creator, { ...plan, time: "25:00" }, 400);
        await call(creator, { ...plan, day: "2026-02-29" }, 400);
        await call(creator, plan);
        const planned = await getItem();
        assert.equal(planned.state, "Draft");
        assert.equal(planned.due, "2026-12-30T00:01");
        assert.equal(planned.assignee, member);
        assert.equal(planned.campaign, c.id);
        await call(creator, plan, 409);
        await call(creator, { action: "edit", id, revision: 2, draft }, 409);
        const edit = { ...c, action: "editCampaign", goal: "Updated" };
        await call(admin, { ...edit, starts: "2027-01-01" }, 409);
        await call(admin, edit);
        await call(admin, edit, 409);
        const unplan = { action: "unplanPost", id, revision: 2 };
        await call(creator, unplan);
        assert.equal((await getItem()).due, null);
        await call(creator, { action: "submit", id, revision: 3 });
        await call(reviewer, { action: "approve", id, revision: 4 });
        await call(admin, {
          ...plan,
          revision: 5,
          day: campaign.ends,
          time: "23:59",
          assignee: (await call(reviewer)).me.id,
        });
        const moved = await getItem();
        assert.equal(moved.due, "2027-01-05T23:59");
        assert.equal(moved.state, "Approved");
        await call(creator, { ...unplan, revision: 6 }, 403);
        const receipt = { action: "shared", id, revision: 6, link: "https://twitter.com/example/status/1?s=20" };
        await call(reviewer, { ...receipt, link: "https://x.com/example" }, 400);
        await call(reviewer, { ...receipt, revision: 5 }, 409);
        await call(reviewer, receipt);
        await call(reviewer, receipt, 409);
        assert.equal((await getItem()).permalink, "https://x.com/example/status/1");
        const shared = await getItem();
        assert.equal(shared.state, "Shared");
        assert.equal(shared.campaign, c.id);
        await call(admin, { ...unplan, revision: 7 }, 409);
        const reply = await call(creator, { action: "create", draft });
        await call(admin, { ...plan, id: reply.id }, 409);
      },
    );
    await t.test(
      "private media, validation, duplicate rejection and ordered post attachments",
      async (t) => {
        const create = async (format, colour) =>
          sharp({
            create: {
              width: 860,
              height: 120,
              channels: 3,
              background: colour,
            },
          })
            .toFormat(format)
            .toBuffer();
        const image = await create(
          "jpeg",
          "#" + randomBytes(3).toString("hex"),
        );
        async function upload(
          cookie,
          bytes,
          status = 200,
          station = "",
          type = "jpeg",
          alt = "Tanda platform",
        ) {
          const body = new FormData();
          body.set(
            "image",
            new Blob([bytes], { type: "image/" + type }),
            "टांडा." + type,
          );
          body.set("station", station);
          body.set("alt", alt);
          body.set("caption", "यात्री सुविधा");
          const res = await fetch(base + "/api/hub", {
            method: "POST",
            headers: { cookie, origin: base },
            body,
          });
          const out = await res.json();
          assert.equal(res.status, status, out.error);
          return out.mediaId;
        }
        await upload("", image, 401);
        await upload(viewer, image, 403);
        await upload(admin, Buffer.from("not an image"), 400);
        await upload(admin, Buffer.from("<svg></svg>"), 400);
        await upload(admin, image, 409, "missing");
        await upload(admin, image, 400, "", "png");
        await upload(creator, image, 400, "", "jpeg", " ");
        const first = await upload(creator, image, 200, "Tanda");
        await upload(admin, image, 409);
        const second = await upload(
          reviewer,
          await create("png", "#" + randomBytes(3).toString("hex")),
          200,
          "",
          "png",
        );
        const third = await upload(
          admin,
          await create("webp", "#" + randomBytes(3).toString("hex")),
          200,
          "Malipur",
          "webp",
        );
        const library = (await call(viewer)).media;
        const file = library.find((m) => m.id === first);
        assert.equal(file.caption, "यात्री सुविधा");
        assert.equal(file.format, "jpeg");
        assert.equal(file.image, undefined);
        assert.equal(file.thumbnail, undefined);
        assert.equal(file.original_hash, undefined);
        const get = (cookie, params = "") =>
          fetch(base + "/api/hub?image=" + first + params, {
            headers: { cookie },
          });
        assert.equal((await get("")).status, 401);
        await t.test("suspending a viewer revokes existing gallery and image links", async () => {
          const cookie = await member("Viewer");
          const memberId = (await call(cookie)).me.id;
          const paths = ["mediaPage=1", "image=" + first, "image=" + first + "&size=thumb",
            "image=" + first + "&download=1"];
          async function checkAccess(status) {
            for (const query of paths) {
              const response = await fetch(base + "/api/hub?" + query, { headers: { cookie } });
              await response.arrayBuffer();
              assert.equal(response.status, status, query);
            }
          }
          await checkAccess(200);
          await call(admin, { action: "memberAccess", memberId, operation: "suspend", version: 1 });
          await checkAccess(401);
          await call(admin, { action: "memberAccess", memberId, operation: "reactivate", version: 2 });
          await checkAccess(401);
        });
        const download = await get(viewer, "&download=1");
        assert.equal(download.status, 200);
        assert.match(download.headers.get("content-disposition"), /attachment/);
        assert.equal(download.headers.get("content-type"), "image/jpeg");
        assert.equal((await download.arrayBuffer()).byteLength, file.bytes);
        const mini = await get(reviewer, "&size=thumb");
        assert.equal(mini.headers.get("content-type"), "image/webp");
        assert.equal(
          (await sharp(Buffer.from(await mini.arrayBuffer())).metadata()).width,
          480,
        );
        const edit = {
          action: "editImage",
          mediaId: first,
          revision: 1,
          alt: "नया विवरण",
          caption: "Tanda",
          station: "Tanda",
        };
        await call(reviewer, edit, 403);
        await call(creator, edit);
        await call(creator, edit, 409);
        const post = {
          ...draft,
          kind: "Post",
          category: "Question",
          images: [second, first],
        };
        await call(
          creator,
          { action: "create", draft: { ...post, images: [first, first] } },
          409,
        );
        await call(
          creator,
          { action: "create", draft: { ...post, images: [third] } },
          409,
        );
        await call(
          creator,
          {
            action: "create",
            draft: { ...post, images: Array(5).fill(first) },
          },
          400,
        );
        await call(
          creator,
          { action: "create", draft: { ...draft, images: [first] } },
          400,
        );
        const { id } = await call(creator, { action: "create", draft: post });
        const saved = async () =>
          (await call(viewer)).items.find((i) => i.id === id);
        assert.deepEqual((await saved()).images, [second, first]);
        await t.test(
          "Tanda: reopening and cropping Instagram keeps approved Facebook and X unchanged",
          async () => {
            const first = await upload(
              creator,
              await create("jpeg", "#" + randomBytes(3).toString("hex")),
              200,
              "Tanda",
            );
            const file = (await call(viewer)).media.find((m) => m.id === first);
            const plan = (m, alt) => ({
              alt,
              revision: m.revision,
              rights: "Team owned",
              credit: "",
            });
            const a = plan(file, "Station entrance");
            const b = plan(
              library.find((m) => m.id === second),
              "Platform view",
            );
            const original = {
              ...post,
              images: [second, first],
              mediaPlan: { [first]: a, [second]: b },
            };
            const { id: source } = await call(creator, {
              action: "create",
              draft: original,
            });
            const command = { action: "createVersions", id: source, revision: 1 };
            const ig = { platform: "Instagram", body: "Instagram caption" };
            const x = {
              platform: "X",
              body: "Short caption",
              mediaPlan: original.mediaPlan,
            };
            await call(
              creator,
              { ...command, targets: [{ ...ig, images: [first, third] }] },
              409,
            );
            await call(
              creator,
              {
                ...command,
                targets: [
                  {
                    ...ig,
                    mediaPlan: { [first]: a, [second]: { ...b, revision: 55 } },
                  },
                ],
              },
              409,
            );
            const {
              ids: [insta, short],
            } = await call(creator, { ...command, targets: [ig, x] });
            const read = async (id) =>
              (await call(viewer)).items.find((i) => i.id === id);
            const approve = async (id, revision) => {
              await call(creator, { action: "submit", id, revision });
              await call(reviewer, { action: "approve", id, revision: revision + 1 });
            };
            await approve(source, 2);
            await approve(short, 1);
            const pending = await read(insta);
            const xBefore = await read(short);
            assert.equal(xBefore.state, "Approved");
            assert.equal(pending.mediaPlan[first].rights, "Pending");
            assert.equal(pending.mediaPlan[first].alt, a.alt);
            await call(creator, { action: "submit", id: insta, revision: 1 }, 409);
            const edit = (revision, draft) => ({
              action: "edit",
              id: insta,
              revision,
              draft,
            });
            await call(creator, edit(1, { ...original, ...ig }));
            await approve(insta, 2);
            const before = [await read(source), await read(short)];
            const reopen = { action: "reopenPost", id: insta, revision: 4 };
            await call(reviewer, reopen, 403);
            await call(creator, reopen);
            const crop = { shape: "4:5", x: 100, y: 50 };
            const cropped = {
              ...original,
              ...ig,
              images: [first, second],
              mediaPlan: {
                [first]: {
                  ...a,
                  crop,
                  alt: "Portrait detail",
                  rights: "Credit required",
                  credit: "Photo by team",
                },
                [second]: b,
              },
            };
            await call(viewer, edit(5, cropped), 403);
            await call(
              creator,
              edit(5, {
                ...cropped,
                mediaPlan: {
                  ...cropped.mediaPlan,
                  [first]: { ...a, crop: { ...crop, x: 101 } },
                },
              }),
              400,
            );
            await call(
              creator,
              edit(5, {
                ...cropped,
                mediaPlan: { ...cropped.mediaPlan, [first]: { ...a, crop, alt: " " } },
              }),
              400,
            );
            await call(creator, edit(5, cropped));
            await call(creator, edit(5, cropped), 409);
            const saved = await read(insta);
            const copy = saved.images[0];
            assert.notEqual(copy, first);
            assert.equal(saved.images[1], second);
            assert.equal(saved.state, "Draft");
            assert.equal(saved.mediaPlan[copy].alt, "Portrait detail");
            const libraryNow = (await call(viewer)).media;
            const photo = libraryNow.find((m) => m.id === copy);
            assert.equal(photo.crop_of, first);
            assert.equal(photo.station, "Tanda");
            assert.deepEqual(photo.crop_rect, {
              left: 764,
              top: 0,
              width: 96,
              height: 120,
            });
            const data = await fetch(base + "/api/hub?image=" + copy, {
              headers: { cookie: viewer },
            });
            const metadata = await sharp(
              Buffer.from(await data.arrayBuffer()),
            ).metadata();
            assert.equal(metadata.width, 96);
            assert.equal(metadata.height, 120);
            assert.equal(metadata.exif, undefined);
            assert.equal(libraryNow.find((m) => m.id === first).alt, file.alt);
            await call(creator, { action: "submit", id: insta, revision: 6 }, 409);
            await call(
              creator,
              edit(6, { ...saved, body: "Instagram caption\nPhoto by team" }),
            );
            await approve(insta, 7);
            assert.equal((await read(insta)).state, "Approved");
            const manual = { action: "shared", id: insta, revision: 9, link: "https://www.instagram.com/p/demo_031/" };
            await call(creator, { ...manual, revision: 8 }, 409);
            await call(creator, { ...manual, link: "https://www.facebook.com/example" }, 400);
            await call(creator, manual);
            const recorded = await read(insta);
            assert.equal(recorded.state, "Shared");
            assert.equal(recorded.permalink, manual.link);
            await call(creator, manual, 409);
            assert.deepEqual([await read(source), await read(short)], before);
          },
        );
        const remove = { action: "deleteImage", mediaId: first, revision: 2 };
        await call(creator, remove, 403);
        await call(admin, remove, 409);
        await call(admin, { ...edit, revision: 2 }, 409);
        await call(
          creator,
          {
            action: "edit",
            id,
            revision: 1,
            draft: { ...post, images: [third] },
          },
          409,
        );
        assert.deepEqual((await saved()).images, [second, first]);
        await call(creator, {
          action: "edit",
          id,
          revision: 1,
          draft: { ...post, images: [second], mediaPlan: { [second]: { alt: "Platform", revision: 1, rights: "Team owned", credit: "" } } },
        });
        await call(admin, remove);
        assert.equal((await get(admin)).status, 404);
        await call(creator, { action: "submit", id, revision: 2 });
        await call(reviewer, { action: "approve", id, revision: 3 });
        await call(
          creator,
          { action: "edit", id, revision: 4, draft: { ...post, images: [] } },
          409,
        );
        await call(
          admin,
          { action: "deleteImage", mediaId: second, revision: 1 },
          409,
        );
        assert.deepEqual((await saved()).images, [second]);
        await call(admin, {
          action: "deleteImage",
          mediaId: third,
          revision: 1,
        });
      },
    );
    await t.test(
      "linked drafts keep ordered media and independent review, plan and credit",
      async () => {
        const media = (await call(creator)).media
          .filter((m) => !m.station || m.station === "Tanda")
          .map((m) => m.id)
          .slice(0, 4);
        assert.ok(media.length);
        const post = {
          ...draft,
          kind: "Post",
          incoming: "",
          source: "https://example.org/report",
          images: media,
          mediaPlan: Object.fromEntries(media.map(id => [id, { revision: 1, alt: "Tanda", rights: "Team owned", credit: "" }])),
        };
        const { id } = await call(creator, { action: "create", draft: post });
        const x = { platform: "X", body: "टांडा पर आपकी राय?" };
        const ig = { platform: "Instagram", body: "रेल सेवा #ANRVS" };
        const command = {
          action: "createVersions",
          id,
          revision: 1,
          targets: [x, ig],
        };
        await call(viewer, command, 403);
        await call(reviewer, command, 403);
        await call(creator, { ...command, targets: [x, x] }, 400);
        await call(
          creator,
          { ...command, targets: [ig, { ...x, body: " " }] },
          400,
        );
        await call(
          creator,
          { ...command, targets: [{ ...x, platform: "Facebook" }] },
          400,
        );
        await call(creator, { action: "submit", id, revision: 1 });
        await call(reviewer, {
          action: "approve",
          id,
          revision: 2,
          verified: true,
        });
        await call(creator, command, 409);
        const { ids } = await call(reviewer, { ...command, revision: 3 });
        const d = await call(reviewer);
        const group = d.items.filter((i) => i.version_group === id);
        assert.equal(group.length, 3);
        assert.equal(group.find((i) => i.id === id).state, "Approved");
        for (const [n, target] of [ig, x].entries()) {
          const version = group.find((i) => i.id === ids[n]);
          assert.equal(version.platform, target.platform);
          assert.equal(version.body, target.body);
          assert.equal(version.author, d.me.id);
          assert.equal(version.state, "Draft");
          assert.equal(version.source, post.source);
          assert.equal(version.due, null);
          assert.equal(version.permalink, "");
          assert.deepEqual(version.images, media);
        }
        const edit = { id: ids[0], action: "edit", revision: 1 };
        await call(reviewer, { ...edit, draft: post }, 409);
        await call(
          reviewer,
          {
            ...edit,
            draft: { ...post, ...ig, station: "Malipur", images: [] },
          },
          409,
        );
        await call(reviewer, {
          ...edit,
          draft: { ...post, ...ig, body: "Changed", images: [], mediaPlan: {} },
        });
        await call(reviewer, { ...command, id: ids[1], targets: [ig] }, 409);
        const after = (await call(viewer)).items.find((i) => i.id === ids[1]);
        assert.deepEqual(after.images, media);
        assert.equal(after.body, x.body);
        const single = await call(creator, { action: "create", draft: post });
        const once = { ...command, id: single.id, targets: [x] };
        await call(creator, once);
        await call(creator, { ...command, id: single.id, revision: 2 }, 409);
        assert.equal(
          (await call(viewer)).items.filter(
            (i) => i.version_group === single.id,
          ).length,
          2,
        );
        const reply = await call(creator, { action: "create", draft });
        await call(creator, { ...once, id: reply.id }, 403);
      },
    );
    const { id } = await call(admin, { action: "create", draft });
    const action = (action, revision, extra = {}) => ({
      action,
      revision,
      id,
      ...extra,
    });
    await t.test("viewer and source checks", async () => {
      await call(viewer, { action: "create", draft }, 403);
      await call(admin, action("submit", 1), 400);
      draft.source = "https://example.org/test";
      await call(creator, action("edit", 1, { draft }), 409);
      await call(admin, action("edit", 1, { draft }));
      await call(admin, action("submit", 2));
    });
    await t.test(
      "review, feedback, author lock and stale edit protection",
      async () => {
        await call(admin, action("approve", 3, { verified: true }), 403);
        await call(creator, action("approve", 3, { verified: true }), 403);
        await call(reviewer, action("approve", 3), 400);
        await call(reviewer, action("return", 3, { note: "Please revise" }));
        await call(admin, action("edit", 4, { draft }));
        await call(admin, action("edit", 4, { draft }), 409);
        await call(admin, action("submit", 5));
      },
    );
    await t.test("concurrent review only records one decision", async () => {
      const result = await Promise.all(
        [1, 2].map(() =>
          fetch(base + "/api/hub", {
            method: "POST",
            headers: {
              origin: base,
              cookie: reviewer,
              "content-type": "application/json",
            },
            body: JSON.stringify(action("approve", 6, { verified: true })),
          }),
        ),
      );
      assert.deepEqual(result.map((r) => r.status).sort(), [200, 409]);
      await call(admin, action("edit", 7, { draft }), 409);
      await call(admin, action("reopenReply", 7), 403); // unlinked manual reply
    });
    await t.test("campaigns keep topic and station identity without duplicating plans", async () => {
      const { stationKey: basti } = await call(admin,{...sample,name:"Basti",code:"BST"});
      const topicData = {action:"addTopic",station:"Tanda",kind:"Project",title:"Passenger service",
        status:"Proposed",notes:"",evidence:"None",reference:"",document_date:null,source:""};
      const {topic} = await call(admin,topicData);
      const c = {action:"addCampaign",name:"Tanda - Basti",goal:"",starts:"2027-01-01",ends:"2027-01-31",
        links:{stations:["Tanda",basti],topics:[topic]}};
      await call(creator,c,403);
      await call(admin,{...c,links:{stations:[basti],topics:[topic]}},400);
      await call(admin,{...c,links:{stations:["Tanda","bogus"],topics:[]}},400);
      await call(admin,c);
      const chord = ["Tanda","Akbarpur Junction","Katehari"];
      await call(reviewer,{...c,name:"Chord",links:{stations:chord,topics:[]}});
      await call(admin,{...sample,station:basti,action:"editStation",revision:1,name:"Basti Road",code:"BST"});
      await call(admin,{...topicData,action:"editTopic",revision:1,topic,title:"New title"});
      const desk = await call(viewer);
      const route = desk.campaigns.find(r=>r.name===c.name);
      assert.deepEqual(route.stations.sort(),[basti,"Tanda"].sort());
      assert.deepEqual(route.topics,[topic]);
      assert.equal(desk.campaigns.filter(r=>r.name==="Chord").length,1);
      assert.deepEqual(desk.campaigns.find(r=>r.name==="Chord").stations.sort(),chord.sort());
      const {id} = await call(creator,{action:"create",draft:{...draft,kind:"Post",category:"Demand"}});
      const get = async () => (await call(viewer)).items.find(i => i.id===id);
      assert.equal((await get()).campaign,null);
      const writer = (await call(creator)).me.id;
      await call(admin,{action:"planPost",id,revision:1,day:c.starts,time:"12:00",assignee:writer,campaign:route.id});
      const update = {...c,action:"editCampaign",id:route.id,revision:1,goal:"Updated"};
      await call(reviewer,update);
      await call(admin,update,409);
      assert.equal((await get()).campaign,route.id);
      await call(creator,{action:"submit",id,revision:2});
      const assign = {action:"assignReviewer",id,revision:3,reviewer:writer};
      await call(admin,assign,400);
      await call(creator,assign,403);
      await call(viewer,assign,403);
      const other = (await call(await member("Reviewer"))).me.id;
      const race = await Promise.all([admin,reviewer].map(cookie =>
        fetch(base+"/api/hub",{method:"POST",headers:{origin:base,"content-type":"application/json",cookie},
          body:JSON.stringify({...assign,reviewer:other})})));
      assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
      const assigned = await get();
      assert.equal(assigned.assignee,writer);
      assert.equal(assigned.reviewer_id,other);
      assert.equal(assigned.revision,4);
      await call(admin,{action:"approve",id,revision:4},403);
      await call(admin,{action:"memberAccess",memberId:other,operation:"suspend",version:1});
      await call(admin,{...assign,revision:4,reviewer:other},400);
      await call(admin,{...assign,revision:4,reviewer:(await call(reviewer)).me.id});
      await call(reviewer,{action:"approve",id,revision:5});
      assert.equal((await get()).reviewer_id,null);
      assert.equal((await get()).assignee,writer);
      const own = await call(admin,{action:"create",draft:{...draft,category:"Feedback"}});
      await call(admin,{action:"submit",id:own.id,revision:1});
      await call(admin,{...assign,id:own.id,revision:2,reviewer:(await call(admin)).me.id},400);
      await call(admin,{action:"approve",id:own.id,revision:2},403);
    });
    await t.test("Hindi templates check permissions, privacy and concurrent edits without creating replies", async () => {
      const template = {action:"saveTemplate",topic:"Public sources",body:"कृपया आधिकारिक लिंक साझा करें।"};
      const before = await call(creator);
      for (const cookie of [creator,viewer]) await call(cookie,template,403);
      for (const detail of ["98765 43210","qa@example.org","PNR"]) {
        await call(admin,{...template,body:template.body+detail},400);
        await call(reviewer,{...template,topic:detail},400);
      }
      await call(reviewer,template);
      const saved = (await call(creator)).templates.find(t=>t.topic===template.topic);
      assert.equal(saved.body,template.body);
      const update = {...template,...saved,body:"कृपया सार्वजनिक लिंक साझा करें।"};
      await call(admin,update);
      await call(reviewer,update,409);
      assert.deepEqual((await call(viewer)).templates,[]);
      assert.equal((await call(creator)).items.length,before.items.length);
    });
    await t.test("source decisions lock the original publication and require the exact independently reviewed revision", async()=>{
      const proof = {issuer:"Division",page_ref:"Page 1",excerpt:"सर्वे का विवरण",claim_type:"Survey",
        issue_owner:null,original_post:"",correction_url:"",resolution_proof:""};
      const data = {action:"addTopic",station:"Tanda",kind:"Project",status:"Proposed",title:"Passenger service",
        notes:"PRIVATE NOTE",source:"https://example.org/one",reference:"R/1",document_date:"2020-01-01",
        evidence:"RTI reply",source_checked:true,proof};
      const {topic} = await call(creator,data);
      const ref = {topic,revision:1};
      const document = {...draft,source:data.source,category:"Feedback",sourceRef:ref};
      const create = extra => call(creator,{action:"create",draft:{...document,...extra}},409);
      await create({station:"Malipur"});
      await create({source:"https://example.org/wrong"});
      await create({sourceRef:{topic,revision:2}});
      const {id} = await call(creator,{action:"create",draft:document});
      const held = await call(creator,{action:"create",draft:document});
      const historical = await call(creator,{action:"create",draft:{...document,sourceRef:null,kind:"Post"}});
      const publish = async (item,writer,second) => {
        await call(writer,{action:"submit",id:item,revision:1});
        await call(second,{action:"approve",id:item,revision:2});
        await call(writer,{action:"shared",id:item,revision:3,link:"https://www.facebook.com/example/posts/"+item});
      };
      await publish(id,creator,reviewer);
      await publish(historical.id,creator,reviewer);
      const original = (await call(viewer)).items.find(i=>i.id===id);
      assert.deepEqual(original.sourceRef,ref);
      const edit = {...data,action:"editTopic",topic,revision:1,source:"https://example.org/two",document_date:"2020-02-01"};
      await call(creator,edit);
      await call(creator,{action:"submit",id:held.id,revision:1},409);
      const link = {action:"decideSource",decision:"Link",id:historical.id,revision:4,ref,confirm:true};
      await call(creator,link,403);
      await call(admin,link);
      await call(admin,link,409);
      const decide = {...link,id,ref:{topic,revision:2},decision:"Correct"};
      for (const cookie of [viewer,creator]) await call(cookie,decide,403);
      await call(admin,decide,409);
      await call(reviewer,{...decide,action:"reviewSource",topic,station:"Tanda",revision:2},400);
      const review = {action:"reviewSource",topic,station:"Tanda",revision:2,confirm:true};
      await call(creator,review,403);
      await call(reviewer,review);
      await call(admin,{...decide,ref},409);
      await call(admin,{...decide,revision:3},409);
      const race = await Promise.all([reviewer,admin].map(cookie=>fetch(base+"/api/hub",{
        method:"POST",headers:{origin:base,cookie,"content-type":"application/json"},body:JSON.stringify(decide)})));
      assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
      const after = await call(admin);
      const decisions = after.sourceDecisions.filter(d=>d.item===id);
      assert.equal(decisions.length,1);
      assert.deepEqual(after.items.find(i=>i.id===id),original);
      const correction = after.items.find(i=>i.id===decisions[0].correction);
      assert.equal(correction.state,"Draft");
      assert.equal(correction.kind,"Post");
      assert.equal(correction.source,edit.source);
      assert.equal(correction.facebook_comment,null);
      assert.doesNotMatch(correction.body,/PRIVATE|R\/1/);
      assert.match(correction.body,/तारीख की पुष्टि नहीं होती/);
      const byAdmin = correction.author===after.me.id;
      const author = byAdmin ? admin : reviewer;
      await call(author,{action:"edit",id:correction.id,revision:1,draft:{...correction,sourceRef:null}},409);
      await call(author,{action:"submit",id:correction.id,revision:1});
      await call(byAdmin?reviewer:admin,{action:"approve",id:correction.id,revision:2});
      await call(author,{action:"shared",id:correction.id,revision:3,link:original.permalink},400);
      await call(author,{action:"shared",id:correction.id,revision:3,
        link:"https://www.facebook.com/example/posts/"+correction.id});
      const updated = await call(creator);
      assert.ok(updated.items.find(i=>i.id===correction.id).permalink.endsWith("/"+correction.id));
      assert.deepEqual(updated.items.find(i=>i.id===id),original);
      await call(reviewer,{...decide,id:historical.id,decision:"Keep"});
      await call(admin,{...decide,id:historical.id},409);
      await call(creator,{...edit,revision:2,document_date:"2020-03-01"});
      await call(admin,{...decide,ref:{topic,revision:3}},409);
      await call(admin,{...decide,decision:"Keep"},409);
    });
    const account = {
      name: "test" + random().slice(0, 12),
      password: random(),
    };
    const { code } = await call(admin, { action: "invite", role: "Creator" });
    let client = (await call("", { action: "join", code, ...account })).cookie;
    const login = async () =>
      (await call("", { action: "login", ...account })).cookie;
    const memberId = (await call(client)).me.id;
    const change = (operation, version, role) => ({
      action: "memberAccess",
      operation,
      version,
      role,
      memberId,
    });
    await t.test(
      "access controls protect the admin and hide session metadata",
      async () => {
        const overview = await call(viewer);
        const target = overview.members.find((m) => m.id === memberId);
        assert.equal(target.session_count, null);
        assert.equal(target.last_login, null);
        assert.equal(target.secret, undefined);
        await call(reviewer, change("suspend", 1), 403);
        await call(
          admin,
          { ...change("suspend", 1), memberId: (await call(admin)).me.id },
          403,
        );
        await call(admin, change("role", 1, "Admin"), 400);
      },
    );
    await t.test(
      "role changes revoke previous sessions and reject stale actions",
      async () => {
        const second = await login();
        await call(admin, change("role", 1, "Viewer"));
        await call(client, null, 401);
        await call(second, null, 401);
        await call(admin, change("suspend", 1), 409);
        client = await login();
        assert.equal((await call(client)).me.role, "Viewer");
        await call(client, { action: "create", draft }, 403);
      },
    );
    await t.test(
      "suspension blocks login and reactivation requires a fresh login",
      async () => {
        await call(admin, change("suspend", 2));
        await call(client, null, 401);
        await call("", { action: "login", ...account }, 401);
        await call(admin, change("reactivate", 3));
        await call(client, null, 401);
        client = await login();
        await call(admin, change("signOut", 4));
        await call(client, null, 401);
        client = await login();
      },
    );
    await t.test(
      "sign out other sessions preserves the current one",
      async () => {
        const second = await login();
        await call(client, { action: "signOutOthers" });
        await call(second, null, 401);
        const summary = (await call(client)).members.find(
          (m) => m.id === memberId,
        );
        assert.equal(summary.session_count, 1);
        assert.ok(summary.last_login);
      },
    );
    await t.test(
      "password changes require the old password and sign out every session",
      async () => {
        const second = await login();
        const newPassword = random();
        const body = {
          action: "password",
          currentPassword: account.password,
          newPassword,
        };
        await call(client, { ...body, currentPassword: random() }, 403);
        await call(client, { ...body, newPassword: account.password }, 400);
        await call(client, { ...body, newPassword: "short" }, 400);
        await call(client, body);
        await call(client, null, 401);
        await call(second, null, 401);
        await call("", { action: "login", ...account }, 401);
        account.password = newPassword;
        client = await login();
        const overview = await call(client);
        assert.equal(overview.me.role, "Viewer");
        assert.ok(
          overview.events.some(
            (e) => e.action === "suspended " + account.name.toLowerCase(),
          ),
        );
        assert.ok(!JSON.stringify(overview).includes(newPassword));
      },
    );
    await t.test(
      "only admin sees pending invite IDs and may revoke them",
      async () => {
        const issued = await call(admin, { action: "invite", role: "Creator" });
        const view = await call(admin);
        assert.ok(view.invites.some((i) => i.invite_id === issued.inviteId));
        assert.ok(!JSON.stringify(view).includes(issued.code));
        assert.deepEqual((await call(viewer)).invites, []);
        const revoke = { action: "revokeInvite", inviteId: issued.inviteId };
        await call(viewer, revoke, 403);
        await call(admin, revoke);
        await call(admin, revoke, 409);
        await call(
          "",
          {
            action: "join",
            name: "unused",
            password: random(),
            code: issued.code,
          },
          400,
        );
      },
    );
    const issueRecovery = async () =>
      (
        await call(client, {
          action: "newRecovery",
          currentPassword: account.password,
        })
      ).recoveryCode;
    const reset = (recovery, password) => ({
      action: "recover",
      name: account.name,
      recovery,
      password,
    });
    await t.test(
      "replacing an offline code invalidates its predecessor",
      async () => {
        await call(
          client,
          { action: "newRecovery", currentPassword: random() },
          403,
        );
        const old = await issueRecovery();
        const fresh = await issueRecovery();
        assert.notEqual(old, fresh);
        const own = await call(client);
        assert.equal(own.hasRecovery, true);
        assert.ok(!JSON.stringify(own).includes(fresh));
        assert.ok(!JSON.stringify(await call(admin)).includes(fresh));
        await call("", reset(old, random()), 400);
      },
    );
    await t.test(
      "recovery is single-use, rotates the code and ends existing sessions",
      async () => {
        const recovery = await issueRecovery();
        const newPassword = random();
        const result = await call("", reset(recovery, newPassword));
        assert.equal(result.recovered, true);
        assert.ok(result.recoveryCode && result.recoveryCode !== recovery);
        await call(client, null, 401);
        await call("", reset(recovery, random()), 400);
        account.password = newPassword;
        client = await login();
        const nextPassword = random();
        await call(client, {
          action: "password",
          currentPassword: newPassword,
          newPassword: nextPassword,
        });
        account.password = nextPassword;
        client = await login();
        assert.equal((await call(client)).hasRecovery, false);
        await call("", reset(result.recoveryCode, random()), 400);
      },
    );
    await t.test(
      "failed recovery is throttled independently from sign-in",
      async () => {
        // A separate member starts with no failures from code-rotation tests.
        const isolated = {
          name: "limit" + random().slice(0, 10),
          password: random(),
        };
        const invitation = await call(admin, {
          action: "invite",
          role: "Viewer",
        });
        const local = await call("", {
          action: "join",
          code: invitation.code,
          ...isolated,
        });
        const saved = await call(local.cookie, {
          action: "newRecovery",
          currentPassword: isolated.password,
        });
        const invalid = {
          ...reset("invalid-fixture", random()),
          name: isolated.name,
        };
        for (let i = 0; i < 5; i++) await call("", invalid, 400);
        await call("", { ...invalid, recovery: saved.recoveryCode }, 429);
        await call("", { action: "login", ...isolated });
      },
    );
    await t.test(
      "five failed logins pause only that test account",
      async () => {
        const fixture = {
          action: "login",
          name: account.name.toUpperCase(),
          password: "invalid-fixture",
        };
        for (let i = 0; i < 5; i++) await call("", fixture, 401);
        await call("", { action: "login", ...account }, 429);
        assert.equal((await call(admin)).me.role, "Admin");
      },
    );
    await t.test("platform link, activity and logout", async () => {
      await call(
        admin,
        action("shared", 7, { link: "https://x.com/example" }),
        400,
      );
      await call(
        admin,
        action("shared", 7, { link: "https://facebook.com/example" }),
      );
      const result = await call(viewer);
      assert.equal(result.items.find((i) => i.id === id).state, "Shared");
      assert.ok(result.events.some((e) => e.action === "approved"));
      await call(admin, { action: "logout" });
      await call(admin, null, 401);
    });
  },
);
