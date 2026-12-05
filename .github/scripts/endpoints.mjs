// Every endpoint of the API, in one table, for the two suites that read it:
//
//   permission-checks.mjs  each role gets exactly what its permissions allow (401, 403, or in)
//   isolation-checks.mjs   one tenant's ids and rows are a 404, or simply absent, from another
//
// Added an endpoint? Add a row here. Both suites start by reading the controllers in src/Api
// (checkTable, at the bottom) and fail when an [Http...] action has no row, when a row's
// endpoint is gone, or when a row's `needs` isn't what the action's [Authorize] says. So a new
// endpoint can't ship without someone deciding what it needs and whose rows it shows.
//
// Node, not bash and jq like the older check scripts, for the same reason as rule-cases.mjs:
// the cases are data, and it runs on any machine that builds the front end. Plain fetch and
// node:assert, nothing to install.
//
// A row:
//
//   route    "METHOD /path", as the controller writes it, without the ":int".
//   needs    a permission ("customers.edit"), "signed-in" (any signed-in user), or
//            "anonymous" ([AllowAnonymous]).
//   request  (targets) => { path, body }: a request that gets past validation, built from the
//            ids in `targets` (below). Left out where a call would change the session or use
//            up a rate limit; those rows only get the signed-out check.
//   allowed  the status someone with the permission gets for that request when the ids in it
//            belong to nobody: 404 for a row that takes an id, so the permission suite
//            changes nothing.
//   tenant   "by-id"  takes an id: another tenant's id must be a 404.
//            "list"   returns the tenant's rows: another tenant's must not be among them.
//                     isolation-checks.mjs has one check per such route, and fails without it.
//            "none"   not about a tenant's rows; `why` says so.
//
// `targets` is { live, deleted, member, roleId }: a live customer and a deleted one
// ({ id, rowVersion }), a member ({ userId, rowVersion }) and a role's id. The permission
// suite passes ids that don't exist; the isolation suite passes another tenant's real ones.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

export const BASE = process.env.BASE ?? "http://localhost:5080";

const customer = (rowVersion) => ({
  name: "Endpoint check",
  status: "Active",
  rowVersion,
});

export const endpoints = [
  // Auth (src/Api/Auth). Signing in and out, lockout and the rate limits: auth-checks.sh.
  {
    route: "GET /api/auth/antiforgery",
    needs: "anonymous",
    request: () => ({ path: "/api/auth/antiforgery" }),
    allowed: 204,
    tenant: "none",
    why: "Sets a cookie; returns no rows.",
  },
  {
    route: "GET /api/auth/sign-in-info",
    needs: "anonymous",
    request: () => ({ path: "/api/auth/sign-in-info" }),
    allowed: 200,
    tenant: "none",
    why: "What the sign-in page shows; the same for everyone.",
  },
  {
    route: "POST /api/auth/sign-in",
    needs: "anonymous",
    tenant: "none",
    why: "Before there is a session.",
  },
  {
    route: "POST /api/auth/sign-out",
    needs: "signed-in",
    tenant: "none",
    why: "Ends the caller's own session.",
  },
  {
    route: "GET /api/auth/me",
    needs: "signed-in",
    request: () => ({ path: "/api/auth/me" }),
    allowed: 200,
    tenant: "none",
    why: "The caller's own account and tenants.",
  },
  {
    route: "POST /api/auth/switch-tenant",
    needs: "signed-in",
    tenant: "none",
    why: "Moves the session; a tenant the caller isn't in is a 403 (auth-checks.sh, role-checks.sh).",
  },
  {
    route: "POST /api/auth/forgot-password",
    needs: "anonymous",
    tenant: "none",
    why: "Accounts are global (password-checks.sh).",
  },
  {
    route: "POST /api/auth/reset-password",
    needs: "anonymous",
    tenant: "none",
    why: "Accounts are global (password-checks.sh).",
  },
  {
    route: "POST /api/auth/change-password",
    needs: "signed-in",
    tenant: "none",
    why: "The caller's own password (password-checks.sh).",
  },

  // Your own profile (src/Api/Profile). Signed in is enough, with or without a tenant.
  {
    route: "GET /api/profile",
    needs: "signed-in",
    request: () => ({ path: "/api/profile" }),
    allowed: 200,
    tenant: "none",
    why: "The caller's own account, and only the tenants they're an active member of.",
  },
  {
    route: "PUT /api/profile",
    needs: "signed-in",
    // A loaded name that is nobody's: a 409 that changes nothing.
    request: () => ({
      path: "/api/profile",
      body: {
        displayName: "Endpoint check",
        loadedDisplayName: "Not the name anyone has",
      },
    }),
    allowed: 409,
    tenant: "none",
    why: "The caller's own name; its audit entries go only to their active tenants (audit-checks.sh).",
  },

  // Customers (src/Api/Customers).
  {
    route: "GET /api/customers",
    needs: "customers.view",
    request: () => ({ path: "/api/customers" }),
    allowed: 200,
    tenant: "list",
  },
  {
    route: "GET /api/customers/{id}",
    needs: "customers.view",
    request: (t) => ({ path: `/api/customers/${t.live.id}` }),
    allowed: 404,
    tenant: "by-id",
  },
  {
    route: "GET /api/customers/{id}/deleted",
    needs: "customers.edit",
    request: (t) => ({ path: `/api/customers/${t.deleted.id}/deleted` }),
    allowed: 404,
    tenant: "by-id",
  },
  {
    route: "GET /api/customers/{id}/history",
    needs: "customers.view",
    request: (t) => ({ path: `/api/customers/${t.live.id}/history` }),
    allowed: 404,
    tenant: "by-id",
  },
  {
    route: "POST /api/customers",
    needs: "customers.edit",
    // No name: refused by validation (400), after the permission check. Nothing is added.
    request: () => ({ path: "/api/customers", body: { status: "Active" } }),
    allowed: 400,
    tenant: "list",
  },
  {
    route: "PUT /api/customers/{id}",
    needs: "customers.edit",
    request: (t) => ({
      path: `/api/customers/${t.live.id}`,
      body: customer(t.live.rowVersion),
    }),
    allowed: 404,
    tenant: "by-id",
  },
  {
    route: "DELETE /api/customers/{id}",
    needs: "customers.edit",
    request: (t) => ({
      path: `/api/customers/${t.live.id}`,
      body: { rowVersion: t.live.rowVersion },
    }),
    allowed: 404,
    tenant: "by-id",
  },
  {
    route: "POST /api/customers/{id}/restore",
    needs: "customers.edit",
    request: (t) => ({
      path: `/api/customers/${t.deleted.id}/restore`,
      body: { rowVersion: t.deleted.rowVersion },
    }),
    allowed: 404,
    tenant: "by-id",
  },

  // Members (src/Api/Members). The self and last-admin rules: role-checks.sh.
  {
    route: "GET /api/members",
    needs: "members.view",
    request: () => ({ path: "/api/members" }),
    allowed: 200,
    tenant: "list",
  },
  {
    route: "PUT /api/members/{userId}/role",
    needs: "members.manage",
    request: (t) => ({
      path: `/api/members/${t.member.userId}/role`,
      body: { roleId: t.roleId, rowVersion: t.member.rowVersion },
    }),
    allowed: 404,
    tenant: "by-id",
  },
  {
    route: "PUT /api/members/{userId}/status",
    needs: "members.manage",
    request: (t) => ({
      path: `/api/members/${t.member.userId}/status`,
      body: { status: "Disabled", rowVersion: t.member.rowVersion },
    }),
    allowed: 404,
    tenant: "by-id",
  },

  // The audit log (src/Api/Audit).
  {
    route: "GET /api/audit",
    needs: "audit.view",
    request: () => ({ path: "/api/audit" }),
    allowed: 200,
    tenant: "list",
  },

  // The dashboard home (src/Api/Dashboard).
  {
    route: "GET /api/dashboard/customers",
    needs: "customers.view",
    request: () => ({ path: "/api/dashboard/customers" }),
    allowed: 200,
    tenant: "list",
  },
  {
    route: "GET /api/dashboard/activity",
    needs: "audit.view",
    request: () => ({ path: "/api/dashboard/activity" }),
    allowed: 200,
    tenant: "list",
  },
  {
    route: "GET /api/dashboard/jobs",
    needs: "signed-in",
    request: () => ({ path: "/api/dashboard/jobs" }),
    allowed: 200,
    tenant: "none",
    why: "BackgroundJobRuns is global: counts only, the same for every tenant.",
  },

  // The tenant's settings (src/Api/Settings). Always the session's tenant: no id in the path.
  {
    route: "GET /api/settings/name",
    needs: "tenant.manage",
    request: () => ({ path: "/api/settings/name" }),
    allowed: 200,
    tenant: "list",
  },
  {
    route: "PUT /api/settings/name",
    needs: "tenant.manage",
    // A loaded name that is nobody's: a 409 that changes nothing.
    request: () => ({
      path: "/api/settings/name",
      body: { name: "Endpoint check", loadedName: "Not the name of any tenant" },
    }),
    allowed: 409,
    tenant: "list",
  },

  // Demo sandboxes and health.
  {
    route: "POST /api/demo/sandbox",
    needs: "anonymous",
    tenant: "none",
    why: "Makes its own tenants (sandbox-checks.sh).",
  },
  {
    route: "GET /api/health",
    needs: "anonymous",
    request: () => ({ path: "/api/health" }),
    allowed: 200,
    tenant: "none",
    why: "Status and the build stamp.",
  },
  {
    route: "GET /api/health/live",
    needs: "anonymous",
    request: () => ({ path: "/api/health/live" }),
    allowed: 200,
    tenant: "none",
    why: "The status only; never touches the database.",
  },
  {
    route: "GET /api/health/ready",
    needs: "anonymous",
    request: () => ({ path: "/api/health/ready" }),
    allowed: 200,
    tenant: "none",
    why: "The status only; its query is SELECT 1.",
  },
];

// A permission an action checks itself, past its [Authorize] line. checkTable can't see these
// in the attributes, so a new one is added here by hand.
export const extraPermissionCases = [
  {
    name: "GET /api/customers?status=Deleted",
    needs: "customers.edit",
    request: () => ({ path: "/api/customers?status=Deleted" }),
    allowed: 200,
  },
];

// Controllers with no [Http...] actions: the two catch-alls that turn an unknown /api path or
// a missing file into a real 404 (ci.yml's "Production mode" step checks them).
const catchAllControllers = ["ApiNotFoundController.cs", "MissingFileController.cs"];

// The permissions in src/Db/Authorization/Permissions.cs, as { MembersView: "members.view" }.
export function permissionsInCode() {
  const source = readFileSync(
    new URL("../../src/Db/Authorization/Permissions.cs", import.meta.url),
    "utf8",
  );
  const found = {};
  for (const match of source.matchAll(
    /public const string (\w+) = "([a-z.]+)";/g,
  )) {
    found[match[1]] = match[2];
  }

  assert.ok(Object.keys(found).length > 0, "No permissions in Permissions.cs.");
  return found;
}

// Every [Http...] action in src/Api, read from the source: [{ route, needs, file }].
// It reads attributes, one per line, as this repo writes them. An endpoint mapped some other
// way (a minimal API's app.MapGet) wouldn't be seen; CLAUDE.md rules those out.
export function routesInSource() {
  const permissions = permissionsInCode();
  const root = new URL("../../src/Api/", import.meta.url);
  const files = readdirSync(root, { recursive: true })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith("Controller.cs"))
    .filter((file) => !/(^|\/)(bin|obj)\//.test(file));
  const routes = [];

  const needsOf = (attributes) => {
    for (const attribute of attributes) {
      if (attribute.startsWith("AllowAnonymous")) {
        return "anonymous";
      }

      const policy = attribute.match(
        /^Authorize\(Policy = Permissions\.(\w+)\)/,
      );
      if (policy) {
        assert.ok(
          permissions[policy[1]],
          `Permissions.${policy[1]} isn't in Permissions.cs.`,
        );
        return permissions[policy[1]];
      }

      assert.ok(
        !attribute.startsWith("Authorize"),
        `An [Authorize] this check can't read: [${attribute}]`,
      );
    }

    return null;
  };

  for (const file of files) {
    const lines = readFileSync(new URL(file, root), "utf8").split(/\r?\n/);
    let classRoute = null;
    let classNeeds = null;
    let inClass = false;
    let attributes = [];
    let count = 0;

    for (const line of lines) {
      const text = line.trim();
      const attribute = text.match(/^\[(.+)\]$/);
      if (attribute) {
        attributes.push(attribute[1]);
        continue;
      }

      if (text === "" || text.startsWith("//")) {
        continue;
      }

      if (!inClass && /\bclass \w+Controller\b/.test(text)) {
        inClass = true;
        classRoute =
          attributes
            .map((a) => a.match(/^Route\("([^"]*)"\)/))
            .find(Boolean)?.[1] ?? "";
        classNeeds = needsOf(attributes);
      } else if (inClass) {
        const verb = attributes
          .map((a) => a.match(/^Http(Get|Post|Put|Delete|Patch)(?:\("([^"]*)"\))?/))
          .find(Boolean);
        if (verb) {
          const path = [classRoute, verb[2] ?? ""]
            .filter((part) => part !== "")
            .join("/")
            .replace(/\{(\w+):[^}]+\}/g, "{$1}");
          routes.push({
            route: `${verb[1].toUpperCase()} /${path}`,
            needs: needsOf(attributes) ?? classNeeds ?? "signed-in",
            file,
          });
          count += 1;
        }
      }

      attributes = [];
    }

    const name = file.split("/").pop();
    if (catchAllControllers.includes(name)) {
      assert.equal(count, 0, `${file} has [Http...] actions now: give them rows.`);
    } else {
      assert.ok(count > 0, `Found no [Http...] actions in ${file}.`);
    }
  }

  return routes;
}

// The table against the source. Throws with every difference, so one run shows them all.
export function checkTable() {
  const source = routesInSource();
  const problems = [];
  const rows = new Map();

  for (const row of endpoints) {
    if (rows.has(row.route)) {
      problems.push(`${row.route} has two rows.`);
    }

    rows.set(row.route, row);
  }

  for (const found of source) {
    const row = rows.get(found.route);
    if (!row) {
      problems.push(
        `${found.route} (src/Api/${found.file}, needs ${found.needs}) has no row in endpoints.mjs.`,
      );
    } else if (row.needs !== found.needs) {
      problems.push(
        `${found.route}: the row says it needs ${row.needs}, the controller says ${found.needs}.`,
      );
    }
  }

  const inSource = new Set(source.map((found) => found.route));
  for (const row of endpoints) {
    if (!inSource.has(row.route)) {
      problems.push(`${row.route} has a row, and no action in src/Api.`);
    }

    const takesId = row.route.includes("{");
    if (!["by-id", "list", "none"].includes(row.tenant)) {
      problems.push(`${row.route}: tenant must be by-id, list or none.`);
    } else if (takesId && row.tenant !== "by-id") {
      problems.push(`${row.route} takes an id, so its tenant must be by-id.`);
    } else if (!takesId && row.tenant === "by-id") {
      problems.push(`${row.route} takes no id, so it can't be by-id.`);
    }

    if (row.tenant === "none" && !row.why) {
      problems.push(`${row.route}: say why it isn't about a tenant's rows.`);
    }

    if (row.tenant !== "none" && row.needs === "anonymous") {
      problems.push(`${row.route} returns a tenant's rows to anyone.`);
    }

    if (row.tenant !== "none" && !row.request) {
      problems.push(`${row.route} needs a request, so the suites can call it.`);
    }

    if (row.request && row.allowed === undefined) {
      problems.push(`${row.route} has a request and no allowed status.`);
    }

    if (row.tenant === "by-id" && row.allowed !== 404) {
      problems.push(`${row.route}: an id that belongs to nobody should be a 404.`);
    }
  }

  // Every permission guards something here, so each one's 403 gets checked.
  const needed = new Set(
    [...endpoints, ...extraPermissionCases].map((row) => row.needs),
  );
  for (const permission of Object.values(permissionsInCode())) {
    if (!needed.has(permission)) {
      problems.push(
        `${permission} is in Permissions.cs, and no row needs it. Add the endpoint it guards, or a row in extraPermissionCases.`,
      );
    }
  }

  assert.equal(problems.length, 0, problems.join("\n"));
  return source.length;
}

// A browser-like session: a cookie jar, and the antiforgery token sent back as a header on
// every change, as src/Web/src/api.ts does.
export class Session {
  cookies = new Map();

  async send(method, path, body) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (method !== "GET") {
      await this.send("GET", "/api/auth/antiforgery");
      const name = [...this.cookies.keys()].find((key) =>
        key.endsWith("ds-xsrf"),
      );
      headers["X-XSRF-TOKEN"] = this.cookies.get(name);
    }

    headers.Cookie = [...this.cookies]
      .map(([key, value]) => `${key}=${value}`)
      .join("; ");
    const response = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0];
      const at = pair.indexOf("=");
      const value = pair.slice(at + 1);
      if (value === "" || /expires=Thu, 01 Jan 1970/i.test(cookie)) {
        this.cookies.delete(pair.slice(0, at));
      } else {
        this.cookies.set(pair.slice(0, at), value);
      }
    }

    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON: an error page. The status is what the checks compare.
    }

    return { status: response.status, body: json };
  }

  // A row's request, sent the way its route says.
  call(row, targets) {
    const { path, body } = row.request(targets);
    return this.send((row.route ?? row.name).split(" ")[0], path, body);
  }

  // Signs in and returns /me's answer: { currentTenantId, tenants, permissions, ... }.
  async signIn(email, password) {
    const result = await this.send("POST", "/api/auth/sign-in", {
      email,
      password,
    });
    assert.equal(result.status, 200, `Signing in as ${email}.`);
    return result.body;
  }

  // Moves the session to the tenant with this name, and returns /me's answer there.
  async switchTo(tenantName) {
    const me = (await this.send("GET", "/api/auth/me")).body;
    const tenant = me.tenants.find((t) => t.name === tenantName);
    assert.ok(tenant, `${me.user.email} isn't a member of ${tenantName}.`);
    const result = await this.send("POST", "/api/auth/switch-tenant", {
      tenantId: tenant.id,
    });
    assert.equal(result.status, 200, `Switching to ${tenantName}.`);
    return result.body;
  }
}

const failures = [];

// One named check: prints ok or FAIL, and carries on, so a run shows every failure.
export async function check(name, run) {
  try {
    await run();
    console.log(`  ok    ${name}`);
  } catch (error) {
    failures.push(name);
    const message = String(error.message)
      .split("\n")
      .map((line) => `        ${line}`)
      .join("\n");
    console.log(`  FAIL  ${name}\n${message}`);
  }
}

// Ends the script: exit code 1 if any check failed.
export function finish(suite) {
  if (failures.length > 0) {
    console.log(`\n${failures.length} ${suite} check(s) failed:`);
    for (const name of failures) {
      console.log(`  ${name}`);
    }

    process.exit(1);
  }

  console.log(`\nAll ${suite} checks passed.`);
}
