// Tenant isolation, as one suite: every endpoint in endpoints.mjs that works on a tenant's rows,
// called from tenant B with tenant A's ids, is a 404 (not a 403, not data), and A's rows are in
// none of B's lists or numbers. Afterwards A's rows are exactly as they were.
//
// The caller holds every permission in B, so no 403 can stand in for the 404, and sends the
// real RowVersion of A's rows, so a write that got through would land.
//
// Added an endpoint? Give it a row in endpoints.mjs. A row that takes an id ("by-id") is checked
// here with no more work. A row that returns rows ("list") needs a check in `lists` below, and
// the suite fails until it has one.
//
// CI runs it twice: as deployed, and again with the Row-Level Security policy switched off.
// With the policy on, a query that forgot its own "TenantId = @TenantId" still answers 404,
// because the policy hides the row; only the second run shows the API's filters hold without
// the net. (The policy itself is checked straight against SQL Server by rls-checks.sh.)
// To do the same locally, as the admin login, then run this, then turn it back ON:
//
//   ALTER SECURITY POLICY Security.TenantAccessPolicy WITH (STATE = OFF);
//
// CI runs it (.github/workflows/ci.yml) against its own API instance. Locally, after migrate,
// seed and create-user for the member below, with the API in Development:
//
//   BASE=http://localhost:5080 node .github/scripts/isolation-checks.mjs
//
// Expects:
//   admin@example.com   seed's local account: Member in Acme Corporation (tenant A, where it
//                       can add and delete customers) and Admin in Globex Industries (tenant B)
//   someone who is a member of Acme Corporation and not of Globex Industries, to be the member
//   B tries to change (cro@example.com in CI)
//
// Role names appear here as test data. The code under test only ever checks permissions.

import assert from "node:assert/strict";
import {
  BASE,
  Session,
  check,
  checkTable,
  endpoints,
  finish,
  permissionsInCode,
} from "./endpoints.mjs";

const USER = process.env.ISOLATION_USER ?? "admin@example.com";
const PW = process.env.ISOLATION_PW ?? "LocalDevOnly!Admin1";
const A = process.env.TENANT_A ?? "Acme Corporation";
const B = process.env.TENANT_B ?? "Globex Industries";

// Names made in this run start with this, so the checks don't depend on what's already there.
const tag = `iso${Date.now()}`;

console.log(`Tenant isolation checks against ${BASE}`);
console.log("\nThe table (endpoints.mjs) against the controllers in src/Api");
let ready = false;
await check("every action has a row, and says whose rows it works on", () => {
  checkTable();
  ready = true;
});

const session = new Session();
const ok = async (method, path, body, status = 200) => {
  const result = await session.send(method, path, body);
  assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(result.body)}`);
  return result.body;
};

// Every page of a list, as one array of items.
const allPages = async (path) => {
  const items = [];
  for (let page = 1; ; page += 1) {
    const body = await ok("GET", `${path}${path.includes("?") ? "&" : "?"}page=${page}`);
    items.push(...body.items);
    if (body.items.length === 0 || items.length >= body.total) {
      return items;
    }
  }
};

// What B's numbers are: the dashboard's, which must not move when A changes.
const numbersOfB = async () => {
  const customers = await ok("GET", "/api/dashboard/customers?timeZone=UTC");
  const activity = await ok("GET", "/api/dashboard/activity");
  return {
    total: customers.total,
    addedLast30Days: customers.addedLast30Days,
    days: customers.days.map((day) => day.added).join(","),
    changesLast7Days: activity.changesLast7Days,
    newest: activity.recent[0]?.id ?? null,
  };
};

// Tenant A's rows, and what they look like before B tries anything.
const a = { live: null, deleted: null, member: null, roleId: null };
let me = null;
let before = null;
let stateOfA = null;

const readA = async () => {
  const live = await ok("GET", `/api/customers/${a.live.id}`);
  const deleted = await ok("GET", `/api/customers/${a.deleted.id}/deleted`);
  const member = (await ok("GET", "/api/members")).members.find(
    (m) => m.userId === a.member.userId,
  );
  const history = await ok("GET", `/api/customers/${a.live.id}/history`);
  return {
    live: [live.name, live.rowVersion, live.deletedAt],
    deleted: [deleted.name, deleted.rowVersion, deleted.deletedAt],
    member: [member.roleId, member.status, member.rowVersion],
    history: history.total,
  };
};

if (ready) {
  ready = false;
  console.log(`\nSetting up: rows in ${A}, then over to ${B}`);
  await check(`${USER} adds a customer, and adds and deletes another, in ${A}`, async () => {
    await session.signIn(USER, PW);
    await session.switchTo(B);
    before = await numbersOfB();
    const membersOfB = (await ok("GET", "/api/members")).members.map((m) => m.userId);

    await session.switchTo(A);
    a.live = await ok("POST", "/api/customers", { name: `${tag} live`, status: "Active" }, 201);
    const doomed = await ok("POST", "/api/customers", { name: `${tag} deleted`, status: "Active" }, 201);
    await ok("DELETE", `/api/customers/${doomed.id}`, { rowVersion: doomed.rowVersion }, 204);
    a.deleted = await ok("GET", `/api/customers/${doomed.id}/deleted`);

    const members = await ok("GET", "/api/members");
    a.member = members.members.find(
      (m) => !membersOfB.includes(m.userId) && m.status === "Active",
    );
    assert.ok(a.member, `Nobody is an active member of ${A} and not of ${B}. Add one with create-user.`);
    // Another role than the one they have, so the request would be a real change.
    a.roleId = members.roles.find((role) => role.id !== a.member.roleId).id;
    stateOfA = await readA();
  });

  await check(`in ${B}, ${USER} holds every permission, so nothing below can be a 403`, async () => {
    assert.ok(stateOfA, "The setup above failed.");
    me = await session.switchTo(B);
    assert.deepEqual([...me.permissions].sort(), Object.values(permissionsInCode()).sort());
    ready = true;
  });
}

if (!ready) {
  finish("isolation");
}

console.log(`\nBy id: ${A}'s ids, asked for from ${B}, are a 404`);
for (const row of endpoints.filter((row) => row.tenant === "by-id")) {
  await check(`${row.route}: 404`, async () => {
    const result = await session.call(row, a);
    assert.equal(result.status, 404, JSON.stringify(result.body));
    assert.equal(result.body?.status, 404, "ProblemDetails.");
  });
}

await check("GET /api/customers/{id}/history of the deleted one: 404", async () => {
  await ok("GET", `/api/customers/${a.deleted.id}/history`, undefined, 404);
});

// Audit entries this run itself writes in B (adding and deleting "made in B", below).
let madeInB = 0;
const tenantId = (name) => me.tenants.find((tenant) => tenant.name === name).id;

// One check per "list" row: what B gets must have nothing of A's in it.
const lists = {
  "GET /api/customers": async () => {
    const live = await ok("GET", `/api/customers?search=${tag}`);
    assert.equal(live.total, 0, "A's live customer is in B's list.");
    const deleted = await ok("GET", `/api/customers?status=Deleted&search=${tag}`);
    assert.equal(deleted.total, 0, "A's deleted customer is in B's Deleted list.");
    for (const sort of ["name", "email", "status", "updated", "created"]) {
      const ids = (await allPages(`/api/customers?sort=${sort}`)).map((item) => item.id);
      assert.ok(!ids.includes(a.live.id), `A's customer is in B's list, sorted by ${sort}.`);
    }
  },
  "POST /api/customers": async () => {
    // The tenant comes from the session. One named in the body is ignored, not obeyed.
    const made = await ok(
      "POST",
      "/api/customers",
      { name: `${tag} made in B`, status: "Active", tenantId: tenantId(A) },
      201,
    );
    await ok("GET", `/api/customers/${made.id}`);
    await session.switchTo(A);
    await ok("GET", `/api/customers/${made.id}`, undefined, 404);
    const found = await ok("GET", `/api/customers?search=${tag}`);
    assert.deepEqual(found.items.map((item) => item.id), [a.live.id]);
    await session.switchTo(B);
    // Out of B again, so its numbers are as they were for the dashboard checks below.
    await ok("DELETE", `/api/customers/${made.id}`, { rowVersion: made.rowVersion }, 204);
    madeInB = 2;
  },
  "GET /api/members": async () => {
    const members = (await ok("GET", "/api/members")).members;
    assert.ok(!members.some((m) => m.userId === a.member.userId), "A's member is in B's list.");
  },
  "GET /api/audit": async () => {
    // What this user did in A (adding and deleting the customers above) isn't in B's log,
    // and neither is anything about A's member.
    const mine = await allPages(`/api/audit?userId=${me.user.id}&entityType=Customer`);
    const ids = mine.map((entry) => entry.entityId);
    assert.ok(!ids.includes(a.live.id) && !ids.includes(a.deleted.id), "A's entries are in B's log.");
    const about = await allPages("/api/audit?entityType=Member");
    assert.ok(!about.some((entry) => entry.entityId === a.member.userId), "Entries about A's member are in B's log.");

    const tenants = await allPages("/api/audit?entityType=Tenant");
    assert.ok(!tenants.some((entry) => entry.entityId !== tenantId(B)), "Entries about another tenant are in B's log.");
  },
  "GET /api/dashboard/customers": async () => {
    const now = await numbersOfB();
    assert.deepEqual(
      [now.total, now.addedLast30Days, now.days],
      [before.total, before.addedLast30Days, before.days],
      "B's customer numbers moved when A's customers changed.",
    );
  },
  "GET /api/dashboard/activity": async () => {
    const activity = await ok("GET", "/api/dashboard/activity");
    assert.equal(
      activity.changesLast7Days,
      before.changesLast7Days + madeInB,
      "B's count of changes includes A's.",
    );
    const names = activity.recent.map((entry) => entry.entityName);
    assert.ok(
      !names.includes(`${tag} live`) && !names.includes(`${tag} deleted`),
      "A's customers are in B's recent activity.",
    );
  },
  "GET /api/settings/name": async () => {
    const { name } = await ok("GET", "/api/settings/name");
    assert.equal(name, B, "B's settings show another tenant's name.");
  },
  "PUT /api/settings/name": async () => {
    // The tenant comes from the session. One named in the body is ignored, not obeyed: B is
    // renamed, A isn't, and B gets its name back.
    const renamed = await ok("PUT", "/api/settings/name", {
      name: `${B} ${tag}`,
      loadedName: B,
      tenantId: tenantId(A),
    });
    assert.equal(renamed.name, `${B} ${tag}`);
    const names = (await ok("GET", "/api/auth/me")).tenants.map((tenant) => tenant.name).sort();
    assert.deepEqual(names, [A, `${B} ${tag}`].sort(), "The rename reached another tenant.");
    await ok("PUT", "/api/settings/name", { name: B, loadedName: `${B} ${tag}` });
    // B's tenant entries are about B, and none is about A.
    const entries = await allPages("/api/audit?entityType=Tenant");
    assert.ok(entries.length >= 2 && entries.every((entry) => entry.entityId === tenantId(B)));
  },
};

console.log(`\nLists and numbers: nothing of ${A}'s is in what ${B} gets`);
for (const row of endpoints.filter((row) => row.tenant === "list")) {
  const list = lists[row.route];
  if (!list) {
    await check(`${row.route}`, () => {
      assert.fail("A \"list\" row with no check in isolation-checks.mjs (lists). Write one.");
    });
    continue;
  }

  await check(`${row.route}`, list);
}

await check("no check here is for a row that's gone", () => {
  const rows = endpoints.filter((row) => row.tenant === "list").map((row) => row.route);
  assert.deepEqual(Object.keys(lists).filter((route) => !rows.includes(route)), []);
});

console.log(`\nBack in ${A}: nothing changed`);
await check("the customers, the member, the history and the name are as they were", async () => {
  const back = await session.switchTo(A);
  assert.deepEqual(await readA(), stateOfA);
  assert.ok(back.tenants.some((tenant) => tenant.name === A), `${A} has another name.`);
});

finish("isolation");
