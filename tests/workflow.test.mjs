import test from "node:test";
import assert from "node:assert/strict";
import { random } from "../lib/password.mjs";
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
