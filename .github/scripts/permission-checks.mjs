// Permissions, as one suite: every endpoint in endpoints.mjs, called signed out and as each
// role, gets exactly what the role's permissions allow. Signed out is a 401, a role without the
// permission a 403 (ProblemDetails), and a role with it gets in.
//
// Added a permission? Add it to the roles below that a migration grants it to, and give the
// endpoint it guards a row in endpoints.mjs. The suite fails until both are done: a permission
// in Permissions.cs that no row needs, a role whose permissions differ from the list here, and
// a permission that every account here has (so its 403 would never be seen) are all failures.
//
// The requests change nothing: every id in them belongs to nobody, so getting past the
// permission check ends in a 404 (or a 400 from validation), and that is the answer that
// proves the caller was let in.
//
// CI runs it (.github/workflows/ci.yml) against its own API instance. Locally, after migrate,
// seed and the users below, with the API in Development:
//
//   BASE=http://localhost:5080 node .github/scripts/permission-checks.mjs
//
// Expects these users (the "Create users" steps in ci.yml), all with the password
// a-long-enough-password (PW to change it):
//   cadmin@example.com    Admin in Acme Corporation
//   cmem@example.com      Member in Acme Corporation
//   cro@example.com       Read-only in Acme Corporation
//   notenant@example.com  no tenant at all
//
// Role names appear here as test data. The code under test only ever checks permissions.

import assert from "node:assert/strict";
import {
  BASE,
  Session,
  check,
  checkTable,
  endpoints,
  extraPermissionCases,
  finish,
  permissionsInCode,
} from "./endpoints.mjs";

const PW = process.env.PW ?? "a-long-enough-password";
const TENANT = process.env.TENANT ?? "Acme Corporation";

// What each role may do, as the migrations grant it (0009_roles.sql, 0014_customer_permissions.sql,
// 0017_audit_permission.sql, 0024_tenant_manage_permission.sql). "No tenant" is an account that
// belongs to no tenant: no tenant, no permissions, so it is the one caller that shows the 403 of
// a permission every role has.
const roles = [
  {
    name: "Admin",
    email: "cadmin@example.com",
    permissions: [
      "audit.view",
      "customers.edit",
      "customers.view",
      "members.manage",
      "members.view",
      "tenant.manage",
    ],
  },
  {
    name: "Member",
    email: "cmem@example.com",
    permissions: ["customers.edit", "customers.view", "members.view"],
  },
  {
    name: "Read-only",
    email: "cro@example.com",
    permissions: ["customers.view", "members.view"],
  },
  { name: "No tenant", email: "notenant@example.com", permissions: [] },
];

console.log(`Permission checks against ${BASE}`);
console.log("\nThe table (endpoints.mjs) against the controllers in src/Api");
let tableOk = false;
await check("every action has a row, with the permission its [Authorize] names", () => {
  const count = checkTable();
  console.log(`        ${count} actions, ${endpoints.length} rows`);
  tableOk = true;
});

await check("every permission is one some account here has and another lacks", () => {
  const known = Object.values(permissionsInCode()).sort();
  const granted = [...new Set(roles.flatMap((role) => role.permissions))].sort();
  assert.deepEqual(granted, known, "The roles above, together, against Permissions.cs.");
  for (const permission of known) {
    assert.ok(
      roles.some((role) => !role.permissions.includes(permission)),
      `Every account here has ${permission}, so nothing shows its 403.`,
    );
  }
});

if (!tableOk) {
  finish("permission");
}

// Ids that belong to nobody, and a RowVersion no row has.
const NOBODY = 2147483647;
const NO_VERSION = "AAAAAAAAAAE=";
const targets = {
  live: { id: NOBODY, rowVersion: NO_VERSION },
  deleted: { id: NOBODY, rowVersion: NO_VERSION },
  member: { userId: NOBODY, rowVersion: NO_VERSION },
  roleId: null,
};

const cases = [...endpoints, ...extraPermissionCases];
const nameOf = (row) => row.route ?? row.name;

console.log("\nSigned out: 401 for everything that isn't [AllowAnonymous]");
const signedOut = new Session();
for (const row of cases) {
  const method = nameOf(row).split(" ")[0];
  if (row.needs === "anonymous") {
    if (row.request) {
      await check(`${nameOf(row)}: ${row.allowed}, open to anyone`, async () => {
        const result = await signedOut.call(row, targets);
        assert.equal(result.status, row.allowed, JSON.stringify(result.body));
      });
    }

    continue;
  }

  await check(`${nameOf(row)}: 401`, async () => {
    // A row without a request still has a path: its own route. Signed out, the answer is a
    // 401 before anything in the body is read.
    const { path, body } = row.request
      ? row.request({ ...targets, roleId: 1 })
      : { path: nameOf(row).split(" ")[1], body: {} };
    const result = await signedOut.send(method, path, body);
    assert.equal(result.status, 401, JSON.stringify(result.body));
    assert.equal(result.body?.status, 401, "ProblemDetails, not a redirect or a page.");
  });
}

for (const role of roles) {
  console.log(`\n${role.name} (${role.email})`);
  const session = new Session();
  let me = null;
  await check("signs in, and /me lists exactly this role's permissions", async () => {
    me = await session.signIn(role.email, PW);
    if (role.permissions.length > 0) {
      me = await session.switchTo(TENANT);
    }

    assert.deepEqual([...me.permissions].sort(), role.permissions);
  });
  if (me === null) {
    continue;
  }

  // A real role's id, so the request for a member's role gets as far as looking for the member.
  if (targets.roleId === null && role.permissions.includes("members.view")) {
    const members = await session.send("GET", "/api/members");
    targets.roleId = members.body.roles[0].id;
  }

  for (const row of cases) {
    if (!row.request || row.needs === "anonymous") {
      continue;
    }

    const lets = row.needs === "signed-in" || role.permissions.includes(row.needs);
    const expected = lets ? row.allowed : 403;
    await check(`${nameOf(row)}: ${expected}${lets ? "" : ` (needs ${row.needs})`}`, async () => {
      const result = await session.call(row, { ...targets, roleId: targets.roleId ?? 1 });
      assert.equal(result.status, expected, JSON.stringify(result.body));
      if (!lets) {
        assert.equal(result.body?.title, "You don't have access to this");
      }
    });
  }
}

finish("permission");
