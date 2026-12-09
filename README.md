# dashboard-starter

An opinionated, open-source dashboard starter for building real business apps with **React**, **C# / ASP.NET Core**, and **SQL Server**.

Clone it, rename it, and start on your actual product instead of rebuilding auth, layout, and plumbing for the tenth time.

**Live demo:** [dashboard.mvmorten.com](https://dashboard.mvmorten.com). It's deployed from `main` on every merge, so it always shows the latest step. Click **Try the demo** on the sign-in page and you get your own private sandbox: an account and two tenants with sample members and customers, which nobody else can see. You're an Admin in "Demo", so everything there works for real, and Read-only in "Other Demo": switch between them at the top to see the same person with different permissions. A sandbox is deleted after 2 hours without use, 24 hours at most, or when you sign out.

> **Status:** Version 1.0. Everything on the list in "What's included" is built, checked by CI on every pull request, and running on the live demo. The blog series that built it is finished, one post per step. Dependabot still opens updates, but the feature list is done: this is a starting point to fork and make your own, not a framework to wait on.

---

## Why this exists

Most starter templates fall into one of two camps: a pretty UI with no real backend, or a backend sample with no usable front end. Very few show how a full production app fits together end to end, and fewer still explain *why* each decision was made.

**This project is for developers who want to understand the whole stack.** You should be able to follow any feature from a React component, through the API, to the exact SQL it runs, without digging through framework internals. Most of the choices below follow from that: when a tool does a lot of work you can't see, we usually pick the plainer option you can read.

This repo aims to be:

- **Usable.** A working dashboard you can fork and ship on.
- **Opinionated.** One clear way to do things, not a menu of every option.
- **Explained.** Every major decision is written up in the accompanying blog posts, so you can disagree with it knowingly.

## The stack

| Layer | Choice |
| --- | --- |
| Front end | React + TypeScript, built with Vite. Plain CSS (no UI kit), React Router for pages, TanStack Query for server data |
| API | ASP.NET Core Web API with controllers (C#, current .NET LTS) |
| Database | SQL Server, one shared database for all tenants |
| Data access | Dapper, with hand-written SQL inline in C# |
| Schema changes | Idempotent SQL scripts in `/sql`, applied by an explicit command |
| Multi-tenancy | `TenantId` on every tenant-owned table, backed by SQL Server Row-Level Security |
| Auth | Our own user tables, Argon2id password hashing, ASP.NET Core cookie authentication |
| Email | [Resend](https://resend.com)'s REST API through a plain `HttpClient`, behind an `IEmailSender` interface; locally, emails are text files in `.dev-mail/` |
| Local dev | Docker Compose runs SQL Server only; the API and front end run natively |
| CI and deploy | GitHub Actions: build, lint, and schema checks on every pull request; deploy on every merge to `main` |
| Hosting | Azure App Service (Linux) serving the API and the React build, Azure SQL Database, both created from Bicep in `/infra` |

## Multi-tenancy

- **One shared database, many tenants.** One schema, one migration run, one backup, one connection string. That's the economy of scale that makes SaaS work. See the FAQ for why not one database per tenant.
- **One account, many tenants.** A person signs in once and can belong to several tenants. Nobody wants a separate account for every organization they work with.
- **Global tables** have no `TenantId`: `Users`, `Tenants`, `TenantUsers`, and the role definitions (`Roles`, `RolePermissions`). Your account, email (unique across the system), password hash, and lockout state belong to you, not to any one tenant.
- **Everything else is tenant-owned**: it carries a `TenantId`, the `TenantId` leads its indexes, and every query filters by the current tenant.
- **Row-Level Security is the safety net.** The API puts the current tenant in `SESSION_CONTEXT` on each connection, and a security policy filters every tenant-owned table. A query that forgets its `WHERE TenantId = @TenantId` still can't see another tenant's rows, or write to them. See "Row-Level Security" below.
- **Roles are per tenant.** You can be an admin in one tenant and read-only in another: each membership in `TenantUsers` has exactly one `RoleId`. See "Roles and permissions" below.
- **Switching tenants.** With one tenant you go straight in. With several, you land in the one you used last and can switch from the top bar. The auth cookie holds your user and current tenant; switching checks your membership and issues a new cookie.
- **Removing access works right away.** Memberships can be disabled per tenant, and the API rechecks membership on each request, cached for at most a minute (`Auth:SessionCheckSeconds`). The same check ends every session of a user whose password changed or who is locked out.
- The development seed creates two sample tenants, Acme Corporation and Globex Industries, and a local account in both (`admin@example.com`). A real deployment starts empty: create your first tenant, and if your app only ever needs one, you can ignore the rest.

## Roles and permissions

- **Code checks permissions, never role names.** A permission is an area and an action: `members.view`, `members.manage`. They're all listed in one file, [`src/Db/Authorization/Permissions.cs`](src/Db/Authorization/Permissions.cs), each with a line saying what it allows.
- **A role is a named set of permissions**, defined in the database by a migration (`sql/migrations/0009_roles.sql`) and the same in every tenant. There's no screen for editing roles: they're part of the app's design, like its tables.

  | Role | Permissions |
  | --- | --- |
  | Admin | `members.view`, `members.manage`, `customers.view`, `customers.edit`, `audit.view`, `tenant.manage` |
  | Member | `members.view`, `customers.view`, `customers.edit` |
  | Read-only | `members.view`, `customers.view` |

  The CRUD module (Customers) is where Member and Read-only differ: both can look, only Member and Admin can change. `customers.edit` covers delete and restore too; a fork that wants delete separate adds `customers.delete` with one migration (`sql/migrations/0014_customer_permissions.sql` shows how). `audit.view` is the tenant's audit log, for Admin only: it shows what every member did. `tenant.manage` is the Settings page (renaming the tenant, and whatever settings a fork adds), also Admin only (`sql/migrations/0024_tenant_manage_permission.sql`).
- **One role per membership.** It's a `RoleId` column on `TenantUsers` rather than a separate table, so "exactly one role in each tenant" is kept by the schema itself. New memberships get Member unless you say otherwise.
- **The API checks every request.** Controllers say `[Authorize(Policy = Permissions.MembersManage)]`, and one small handler we own (`src/Api/Auth/PermissionHandler.cs`) answers it. The permissions come from the database with the per-request session check (cached for at most `Auth:SessionCheckSeconds`), never from the cookie, so a changed role or a disabled membership takes effect within a minute, and usually on the very next request when it's changed on the Members page. Not signed in is a 401; signed in without the permission is a 403.
- **The UI only hides things.** `/api/auth/me` returns your permissions in the current tenant, and one helper, `can(permission)` (`src/Web/src/auth/permissions.ts`), hides menu items and buttons you can't use. That's a convenience; the API is the check.
- **Every tenant keeps an admin.** You can't change your own role or disable yourself, and no change may leave a tenant without an active member who can manage members. The rule is in one place (`src/Db/Users/Memberships.cs`), used by the API and the Db runner, and runs in one transaction with the change, under a lock on the tenant, so two admins demoting each other at once can't both succeed.
- **Adding a permission in a fork:** add a constant to `Permissions.cs` (and to the front end's copy in `permissions.ts` if the UI needs it), write a migration that grants it to the roles that should have it, and put `[Authorize(Policy = ...)]` on the endpoints. CI fails if the code and the database don't list the same permissions.

## Demo sandboxes

A public demo needs a way in without an account. Step 7 used one shared account with a published password, which meant switching off anything a visitor could change, and every visitor saw what the last one typed. Now each visitor gets their own sandbox (`src/Api/Demo`).

- **"Try the demo"** posts to an anonymous endpoint (`POST /api/demo/sandbox`) that creates, in one transaction, a user and two tenants ("Demo", where they're Admin, and "Other Demo", where they're Read-only), plus four sample members who are rows of this sandbox only, and sample customers in each tenant (30 businesses in "Demo", 27 people in "Other Demo": more than a page each, and different, so switching tenants shows they're separate). The customers were added over the last four months, about a third of them in the last 30 days, so the dashboard's chart has a shape. "Demo" also starts with a little history: six audit entries by the sample members, and one customer that's already deleted, so there's something to restore. Then it signs them in with the normal cookie. What a sandbox contains is defined in one file, `SandboxDefinition.cs`.
- **Demo rows are marked.** `Users.IsDemo` and `Tenants.IsDemo`, and an `ExpiresAt` on both. A check constraint allows `ExpiresAt` on demo rows only, so a real tenant or user can never expire. Sandbox addresses are on `demo.invalid`, a domain reserved so it can't belong to anyone.
- **A sandbox can't become a real account.** It has no password and can't get one: change password, password reset, and the Db runner's `set-password` all refuse demo users, and there's no way to change an email. Inside its own tenants, though, it's a normal account: the visitor can change members' roles and disable them.
- **Expiry.** A sandbox lasts 2 hours without use and 24 hours at most (`Demo:SandboxIdleMinutes`, `Demo:SandboxHours`). Each session check, at most once a minute, moves the expiry forward; signing out ends it at once, since there's no password to come back with. An expired sandbox's session ends on its next request.
- **Limits on the anonymous endpoint.** The usual antiforgery token, 10 new sandboxes per client address per hour (ASP.NET Core's built-in rate limiter, per IPv4 address or IPv6 /64, behind App Service's forwarded headers), and at most 500 active at once, after which the button says "The demo is busy, try again later." The idle expiry is what keeps the cap honest: filling it takes steady work rather than one burst, because a sandbox nobody uses is gone in two hours.
- **A row cap.** A demo tenant holds at most 200 customers (`Demo:MaxCustomersPerTenant`), and deleted ones count, so adding and deleting in a loop can't grow the table. It's checked in the same transaction as the insert, under a lock on the tenant row, and past it the API answers 422 with a plain message. Real tenants have no cap.
- **Cleanup is background work.** A `BackgroundService` in the API (`SandboxCleanupService`) runs every hour, and once at startup, on a built-in `PeriodicTimer`. It deletes expired demo tenants and users and every row they own, audit entries included (the one thing that ever removes those, see "The audit log"), logging each run and recording it for the dashboard (see "Background jobs"). With several App Service instances, `sp_getapplock` lets one clean at a time. It works on each tenant's rows with that tenant set in `SESSION_CONTEXT`, as a request does, so Row-Level Security applies to it too: no login is exempt.
- **Adding a table?** If it has a `TenantId` column, or a foreign key to `Users` or `Tenants`, add it to `SandboxCleanup.TenantRows` or `SandboxCleanup.UserRows`. With sandboxes on, the API refuses to start until you do, naming the column, and CI proves that check works.
- **Off by default.** A fork doesn't get an anonymous button that creates accounts unless it asks: with `Demo:SandboxesEnabled` false, the button is hidden, the endpoint is a 404, and the cleanup service doesn't run. Development turns it on; the deploy turns it on when the repo variable `DEMO_ENABLED` is `true`.

## Database conventions

- **Dapper, not an ORM.** Queries are plain SQL you can read, tune, and run in SSMS.
- **Inline SQL, parameters only.** Queries live in the C# that uses them, written as raw string literals (`"""`). Values always go in as parameters, never with `$` string interpolation. Dynamic pieces, like a sortable column, come only from a fixed list in code, never straight from user input.
- **Stored procedures only where they help**, such as set-based batch work or heavy reporting. See the FAQ.
- **Keys:** `int` identity on every table, `bigint` on tables that grow without limit (audit log, events). Links that must be unguessable, like password resets and invites, use random tokens, not IDs.
- **Standard columns** on every tenant-owned table. `Customers` (`sql/migrations/0013_customers.sql`) is the one to copy:

  | Column | |
  | --- | --- |
  | `TenantId` | Whose row it is. Leads every index except the primary key, and Row-Level Security filters on it. |
  | `CreatedAt`, `CreatedBy` | When and by whom it was made (`datetime2`, UTC; a user id). |
  | `UpdatedAt`, `UpdatedBy` | The last change. |
  | `DeletedAt`, `DeletedBy` | Soft delete: `NULL` until the row is deleted. |
  | `RowVersion` | `rowversion`, for optimistic concurrency. |

  The `*By` columns are `NULL` when no person did it (a data migration, an import). They're always set from the signed-in user, never from the request.
- **Soft delete.** Deleting sets `DeletedAt` and `DeletedBy`; the row stays, so it can be restored. Every app query says `AND DeletedAt IS NULL` explicitly, updates included, rather than reading through a view that hides deleted rows: you can see it's there in every query, and CI proves it by calling every endpoint on a deleted row. A deleted row is a 404 everywhere. Filtered indexes (`WHERE DeletedAt IS NULL`) keep deleted rows out of the indexes the list reads. (Deleting a demo sandbox removes its rows for real; that's cleanup, not the app.)

  The only queries without that line are the ones that are about deleted rows, each named for it in `CustomerStore`: the Deleted list (`status=Deleted`), `GetDeletedAsync`, `RestoreAsync`, `ExistsIncludingDeletedAsync` (a deleted customer still has a history), the audit log naming a deleted customer, and the demo row cap, which counts them. A fork's next entity follows the same rule: `DeletedAt IS NULL` everywhere, and say so in the name where it isn't.
- **Optimistic concurrency with `rowversion`.** Every read returns the row's version, base64 in JSON. Every change and delete sends it back in the request body, and the `UPDATE` includes it: `WHERE Id = @Id AND TenantId = @TenantId AND RowVersion = @RowVersion AND DeletedAt IS NULL`, with `OUTPUT inserted.RowVersion`. Zero rows changed means one of two things, and the API tells them apart: the row is gone or deleted (`404`), or someone else saved first (`409 Conflict`). A 409 is ProblemDetails with the current `rowVersion` and the `current` record as extensions, so the client can show what changed and merge without asking again. 409 means only "someone else changed this"; other refusals use other codes. Two exceptions, both one field on a global table whose `RowVersion` moves for other reasons: your own display name (see "Your profile") and the tenant's name (see "Settings") send the name you loaded instead, because `Users.RowVersion` changes on every sign-in and a demo tenant's whenever its sandbox's expiry moves. Always write `rowversion`, never `timestamp`: same type, but `timestamp` is the old name and looks like a date.
- **History:** an audit log the app writes itself, in the same transaction as each change. See "The audit log" below.

### The audit log

Who changed what, and when: one row in `AuditLog` (`sql/migrations/0016_audit_log.sql`) per action on an audited entity.

| Column | |
| --- | --- |
| `Id` | `bigint`: this table grows without limit. |
| `TenantId` | Whose entry it is. Tenant-owned, so it's in the Row-Level Security policy. |
| `OccurredAt` | UTC, from the database's clock. |
| `UserId` | The signed-in user, never a value from the request. `NULL` when no person did it (the Db runner). |
| `EntityType`, `EntityId` | `Customer` and its id, `Member` and the member's user id (a role, status or display name change), or `Tenant` and the tenant's own id (a rename). |
| `Action` | `Created`, `Updated`, `Deleted` or `Restored`. |
| `Changes` | JSON, only the fields that changed: `{"name":{"old":"Acme","new":"Acme Ltd"}}`. `NULL` for Deleted and Restored. |

- **The app writes it, in plain sight.** The method that makes a change calls `AuditLog.WriteAsync` (`src/Db/Audit/AuditLog.cs`) right after it, on the same connection and in the same Dapper transaction: both commit or neither does. You can read the audit next to the write (`CustomerStore.UpdateAsync` is the one to copy), and the code already knows who the user is. CI proves the "neither": with entries made impossible to insert, every write endpoint fails and changes nothing.
- **Why not triggers or temporal tables.** A trigger records every write, including ones made by hand in SSMS, but it does its work out of sight and has to be told who the user is through `SESSION_CONTEXT`. Temporal tables keep every past version of a row for free and answer "what did this look like on March 1st?", but they don't know who, and they keep every column. Reach for a trigger when several apps, or people with database access, write the same tables; reach for temporal tables when you need the row as of a date. The trade-off of doing it in the app: a change that doesn't go through the app's code (a data migration, a hand-run `UPDATE`) leaves no entry.
- **What's audited:** Customers (create, change, delete, restore); Members' role and status changes, from the Members page and from the Db runner's `set-role` (which has no user, so those show as done by the system); a person changing their own display name on the profile page, as a `Member` entry in each tenant they're active in (see "Your profile"); and renaming the tenant on the Settings page, as a `Tenant` entry. Not audited: `create-user` adding or re-enabling a membership (invites would add that; they aren't built). Sign-ins aren't here: that's a security log, with different volume and retention.
- **An allow-list of fields, per entity.** An entry records only the fields code names one by one (`CustomerAudit.cs`: name, email, phone, status, notes), never a copy of the row. A new column isn't logged until someone adds it, so a password hash, token or reset code can't end up in the log by accident.
- **Only real changes.** An Updated entry lists the fields that changed, with the old and new value. A save that changes nothing writes nothing at all: no entry, and the row's `UpdatedAt` and `RowVersion` stay as they were, so "last changed" always matches the newest entry. A refused request (400, 403, 404, 409) writes nothing either.
- **Names are joined when the log is read**, not copied into it: an entry stores the user's id, and shows their name as it is now. So after someone renames themselves, their older entries show the new name too; the name change's own entry is where the old one is kept.
- **No backfill.** History starts with the release that added the table. A customer from before it simply has no entries until its next change.
- **Append-only, enforced by the database.** The API's role is denied `UPDATE` and `DELETE` on `AuditLog`, which beats its schema-wide grant, so no bug or injected SQL in the API can rewrite history. The one exception is the demo sandbox cleanup, which removes whole tenants: it calls `dbo.DeleteDemoTenantAuditLog` (`sql/programmable`), a stored procedure that only works for an expired demo tenant. It's the repo's one stored procedure, and that permission boundary is why. CI proves the denials and the refusal.
- **Seeing it:** the History section on each customer's page, and the **Audit log** page (`/audit`, in the menu for anyone with `audit.view`): the tenant's whole log on the data grid, newest first, with filters for the kind of thing and the member who did it, all in the URL. Each row links to the customer (a deleted one's page shows it as deleted) or to Members. The words for an entry are in a pure module with tests, `src/Web/src/audit/changes.ts`.
- **Reading it:** `GET /api/customers/{id}/history` (anyone with `customers.view`; a deleted customer's history needs `customers.edit`) and `GET /api/audit?entityType=&userId=&page=` (`audit.view`). Both are newest first, 25 a page, ordered by `Id`. Filter values come from a fixed list (`AuditLog.EntityTypes`); an unknown one is a `400`.
- **Auditing your next entity:** add its name to `AuditLog.EntityTypes`, and in each method that inserts, updates, deletes or restores it, call `AuditLog.WriteAsync` before the commit, with an `AuditChanges` built from the fields you choose. For an update, read the row first under `UPDLOCK` to get the old values, as `CustomerStore.UpdateAsync` does. Then add a case to `.github/scripts/audit-checks.sh`.
- **Left to a fork:** retention. Nothing here ever deletes old entries. If you need "keep seven years, then purge", write a second stored procedure next to the cleanup's, on purpose, rather than lifting the `DENY`. A log that many people filter by user would also want an index on `(TenantId, UserId, Id)`.

### Row-Level Security

- **One script holds the policy and its predicate**, `sql/programmable/Security.fn_TenantAccessPredicate.sql`. It drops the policy, alters the function, and creates the policy again, listing every tenant-owned table with a filter predicate (reads, and which rows an `UPDATE` or `DELETE` can find) and two block predicates (no inserting into, or moving a row to, another tenant). The runner runs it in one transaction, so no table is ever unprotected.
- **It fails closed.** No tenant in `SESSION_CONTEXT`, no rows: a query sees nothing, an `INSERT` is refused, an `UPDATE` changes nothing.
- **Nobody is exempt**, not the API's login, not the admin login the Db runner uses. Work that isn't a request sets the tenant itself: the demo sandbox cleanup works on each tenant's rows in that tenant's context, and so does the Db runner (below).
- **It's the safety net, not the filter.** Queries still say `WHERE TenantId = @TenantId`, and the policy doesn't hide soft-deleted rows (`AND DeletedAt IS NULL` does).
- **Adding a tenant-owned table?** Add its three lines to the policy, and add it to `SandboxCleanup.TenantRows` (`src/Api/Demo/SandboxCleanup.cs`). CI fails if a table with a `TenantId` column is missing from the policy. `TenantUsers` is the one exception: a global table that happens to have a `TenantId`.
- **Data migrations on a tenant-owned table start with `-- for-each-tenant`.** Written the obvious way, `UPDATE dbo.Customers SET ...` runs with no tenant set, so Row-Level Security shows it no rows, and it "succeeds" having changed nothing. Nothing fails, so nothing tells you. With `-- for-each-tenant` as its first line, the runner runs the migration once per tenant, with that tenant in `SESSION_CONTEXT`, all in one transaction (`TenantSession.ForEachTenantAsync` in `src/Db/Tenants`): if it fails in any tenant, it's rolled back in all of them, and the error names the tenant. Keep schema changes in their own migration before it, and filter by the tenant you're in:

  ```sql
  -- for-each-tenant
  UPDATE dbo.Customers
  SET Status = 'Inactive'
  WHERE TenantId = CAST(SESSION_CONTEXT(N'TenantId') AS int)
    AND Status = 'Dormant';
  ```

### Schema scripts

```
/sql
  /migrations     run once, in order: tables, columns, indexes, data fixes
  /programmable   rerun every time: views, functions, procs, RLS predicates
  /seed           development only: sample data (the local account is made in C#, see below)
```

- **Migrations** are numbered (`0001_tenants.sql`, `0002_users.sql`, ...) and idempotent: each checks before it changes (`IF NOT EXISTS`, `IF COL_LENGTH(...) IS NULL`), so running one twice is safe. Once a migration has run, it's never edited. A change is a new script.
- **Programmable** objects use `CREATE OR ALTER` and are edited in place. The file is the definition.
- **Applying them is a command you run on purpose:**

  ```
  dotnet run --project src/Db -- migrate    # migrations + programmable objects
  dotnet run --project src/Db -- seed       # development only
  ```

  The runner records each migration in a `SchemaVersions` table with a hash of its contents, skips ones already applied, and fails loudly if an applied script was edited. The same command runs on your laptop, in CI, and in deployment.
- **The API never changes the database.** On startup it only checks that the schema is current. If it isn't, it refuses to start and tells you which command to run.
- **Running a copied query in SSMS?** Set the tenant first, or Row-Level Security will return no rows (even as `sa`):

  ```sql
  EXEC sp_set_session_context @key = N'TenantId', @value = 1;
  ```

## The CRUD example: Customers

Customers is the sample module: the pattern to copy for your own tenant-owned records, from the table to the screen. Each layer is one place: the table in `sql/migrations/0013_customers.sql`, the SQL in `src/Api/Customers/CustomerStore.cs`, the endpoints in `CustomersController.cs`, the field rules in `CustomerValidation.cs`, the form's copy of those rules in `src/Web/src/customers/rules.ts`, the calls in `customers.ts`, and the pages in `src/Web/src/pages/Customers.tsx` (the list) and `Customer.tsx` (the form, with its parts in `pages/customer/`).

| Endpoint | Needs | |
| --- | --- | --- |
| `GET /api/customers?search=&status=&sort=&dir=&page=` | `customers.view` | 25 a page, with the total. `search` matches the start of a name or email; `%`, `_` and `[` match only themselves. `status`: `Active` or `Inactive` (none for both), or `Deleted` for the deleted customers instead, which needs `customers.edit`. `sort`: `name` (the default), `email`, `status`, `updated` or `created`; `dir`: `asc` (the default) or `desc`. Ties go by id, in the same direction. Any other value is a `400` that names it. |
| `GET /api/customers/{id}` | `customers.view` | One customer, with its `rowVersion`. |
| `POST /api/customers` | `customers.edit` | `201` with the new customer. |
| `PUT /api/customers/{id}` | `customers.edit` | The fields and the `rowVersion` you loaded. `200`, `404`, or `409` with the current record. A save that changes nothing is a `200` that writes nothing. |
| `DELETE /api/customers/{id}` | `customers.edit` | Soft delete; the `rowVersion` goes in the body. `204`, `404`, or `409`. |
| `GET /api/customers/{id}/deleted` | `customers.edit` | One deleted customer, with who deleted it and when. `404` for a live one. |
| `POST /api/customers/{id}/restore` | `customers.edit` | Brings a deleted customer back; the `rowVersion` goes in the body. `200`, `404` if it isn't deleted, or `409`. |
| `GET /api/customers/{id}/history?page=` | `customers.view` | The customer's audit entries, newest first. A deleted customer's history needs `customers.edit`, like everything about deleted customers; without it, `404`. |

- **Validation is on the server**: `400` with ProblemDetails `errors` keyed by field (`name`, `email`, ...). Text is trimmed, an empty optional field is stored as `NULL`, and the lengths are the column lengths. The form checks the same rules first, so mistakes show without a round trip (see "Forms" below), but the server has the final word.
- **Email isn't unique.** Two customers can share an address (a family, a shared inbox). User accounts are different: `Users.Email` is unique, because it's how you sign in.
- **The list** (`/customers`) is the data grid (below): a table on a wide screen and cards on a phone, with a search box, a status filter, sorting, and 25 a page. All of it is in the URL, so Back, a reload and a shared link show the same page. With `customers.edit`, the status filter has one more choice, **Deleted**: the deleted customers instead of the live ones, which is how you find one to restore.
- **The form** (`/customers/new`, `/customers/{id}`) is built from the shared field components (see "Forms" below) and checks the rules before it saves. Without `customers.edit` the same page shows the fields to read, and there's no "New customer" button. Delete asks once, on the page. Leaving with unsaved changes asks first: closing the tab, or following a link. React Router's `useBlocker` only works in its data mode, so `useUnsavedChangesWarning` listens for link clicks itself. It doesn't catch the browser's Back button.
- **History** is a section at the bottom of the customer's page, for everyone who can see the customer: who, when, and for a change, each field as it was and as it is now. It's a stacked list at every width. A long value (notes can be 2000 characters) shows its start with a "Show all" button. Times are the full date and time in your own time zone, as text, with nothing to hover. A customer from before the audit log existed says so: "Earlier changes weren't recorded."
- **A deleted customer's page** (`customers.edit` only; for anyone else it's "No such customer") shows it plainly as deleted, with who and when, its fields to read, its history, and **Restore**. Restore asks once, on the page, then shows the customer's form with "Customer restored." That notice is kept in memory, not in history state, so a reload doesn't say it again. Restoring needs no cap check in a demo tenant: the row cap already counts deleted rows.
- **One-time notices** that do cross a navigation ("Deleted: ...", "Customer added.", "Password changed") go through one hook, `useArrivalNotice` (`src/Web/src/layout`): it reads the notice from history state once and removes it from the history entry, because history state survives a reload.

### The data grid

Customers, Members and the audit log share one grid, in `src/Web/src/grid/`. It's built by hand, without a grid library: what it needs is a list of columns, header buttons, a sort select for phones and a column picker, about the size of the code a library would need to set it up. TanStack Table would start to earn its place with column resizing or reordering, multi-column sort, or very long lists in the browser; none of those are here yet.

- **The view is in the URL.** `?search=&status=&sort=&dir=&page=`, with the API's own names and values, so the address bar shows the request the list makes. Defaults are left out: the plain list's URL is just `/customers`. A new search, filter or sort goes back to page 1. **Clear** appears when anything differs from the default. The rules are in `listState.ts`, a pure module with tests.
- **Follow a sort from click to SQL:** the header button calls `sortBy()` (`listState.ts`), the URL becomes `?sort=updated&dir=desc`, `useCustomers` sends the same to `GET /api/customers`, the controller checks `updated` against `CustomerStore.SortColumns`, and both steps of the query (below) end `ORDER BY c.UpdatedAt DESC, c.Id DESC`. The request's text only ever picks a key in that list; it never reaches the SQL.
- **Headers are buttons** with `aria-sort` on the sorted column. The first click sorts text A to Z and dates newest first; a second click reverses it. On a phone there are no headers to tap, so a select picks the column and the direction together.
- **Column choices** (wide screens only; the name column can't be hidden) are saved in `localStorage`, per user and grid. It's a display preference and losing it costs a click, so it doesn't earn a table. They stay out of the URL on purpose: a shared link shows the same rows, not your columns.
- **Long emails wrap cleanly**: only before a dot or after the @ (`emailParts.ts`), never mid-word. Cutting them short with an ellipsis would hide the address behind a hover tooltip, and nothing here may need hover. A column too narrow for an address's longest part makes the table scroll in its own box.
- **Members sorts in the browser.** `GET /api/members` sends the whole tenant at once, so another order would fetch the same rows again. `sortRows.ts` uses the API's rules: one column, then the id, empty values first when ascending. When invites make member lists long, Members can move to server paging without changing the grid.
- **Indexes:** every sort has an index in its own order, led by `TenantId` and filtered to live rows: Name and Email from 0013, Updated and Created from 0015, Status from 0023. So no page sorts the tenant's rows. Each also includes `DeletedAt` (0021, 0022): without the column in the index, SQL Server won't answer a `DeletedAt IS NULL` query from the index alone, and the list's total with a status filter read the whole table, every tenant's rows (see "The dashboard home" for how that was found). CI fails on an index filtered to live rows that leaves the column out. They include `Status` too, so the status filter is answered from the index under any sort.
- **A page is found in two steps: its ids, then its rows.** The obvious query (`SELECT` the columns, `ORDER BY`, `OFFSET`) makes SQL Server fetch every row it skips from the table before throwing it away, because the columns it returns aren't all in the index it walks. With 100,000 customers in one tenant, page 400 by name read 30,880 pages and the last page 293,022. `CustomerStore.ListAsync` first asks only for the page's ids, which every sort's index has, then fetches those 25 rows: 321 and 2,151 page reads for the same two pages, and about 85 for page 1 of any sort. One case still looks rows up as it goes: a search under a sort other than name, because those indexes don't hold the name and email.

### Edit conflicts: the three-way merge

Two people open the same customer. One saves. When the other saves, the API answers `409` with the record as it is now. Instead of "someone else changed this, start over", the form merges, field by field, using three versions: what the form loaded (the original), what's in the form (mine), and what the other person saved (theirs).

| The field | Result |
| --- | --- |
| Changed only by me | Keep mine |
| Changed only by them | Take theirs, and list it, so nothing changes without being seen |
| Changed by both, to the same value | Fine |
| Changed by both, to different values | A conflict: yours and theirs side by side (stacked on a phone), and you pick one |

Then you save again. That save sends their `rowVersion`, so if a third person saved in between, it's another 409 and another merge, starting from their version. If the other person deleted the customer, the form says so and offers to save your version as a new customer.

The merge is a pure function with no imports, `src/Web/src/customers/merge.ts`, tested with Node's own test runner (`npm test`, which runs `merge.test.ts`): no test library, and no browser.

### Forms

Every form is built from a few field components in `src/Web/src/forms/`: `TextField` (text, email, phone), `SelectField`, `TextAreaField` and `PasswordField`. Each is a `Field` with its own input inside, and `Field` owns the label, the "(optional)" marker, the hint, the error, and the ids and `aria-describedby` that tie them together. They're built by hand, without a form library. These forms have five fields at most, none of them repeat or depend on each other, and the merge screen fills in values from outside the form. React Hook Form would earn its place with repeating groups (order lines, contacts), a long form whose fields depend on each other, or a multi-step wizard. A schema library like Zod would earn its place with a Node back end that could share the schema.

- **The rules are plain code, written twice.** The server's rules are in `CustomerValidation.cs` and `PasswordRules.cs`. The form has a copy of each, with the same messages word for word: `customers/rules.ts` and `auth/passwordRules.ts`, pure modules with no imports. The client copy is there so people find out sooner. It's never a security boundary: the server checks everything again.
- **CI proves the two copies agree.** The test cases are shared JSON files, `customers/rule-cases.json`, `auth/password-cases.json` and `forms/name-cases.json` (input, then the exact errors or what gets stored). `npm test` runs them against the TypeScript copy, and [`.github/scripts/rule-cases.mjs`](.github/scripts/rule-cases.mjs) runs the same cases against the API. If a rule or a message changes on one side only, one of the two fails. To change a rule, change both copies and add a case.
- **Trimming like .NET.** .NET's `Trim()` and JavaScript's `trim()` don't remove the same characters (U+0085 and U+FEFF differ), so the rules modules trim exactly what .NET does.
- **Follow one field from the screen to the server:** the Notes field is a `TextAreaField` in `pages/customer/CustomerEditor.tsx`. On submit, `useForm` runs `validateCustomer` (`customers/rules.ts`), whose notes check is the same `if` as the one in `CustomerValidation.Validate`, with the same 2000 limit (the column length in `0013_customers.sql`) and the same message. The case "notes one over the limit" in `rule-cases.json` proves both say it.
- **When errors show:** nothing while you type the first time. On submit, every problem at once, with focus on the first field that has one. After that, a field showing an error is checked again on every change, so the error goes as soon as it's fixed. Errors are linked to their fields with `aria-describedby` and read when the field gets focus, never on every key. No error summary at the top: with five fields, focus on the first problem is enough.
- **Character count** on a field with a long limit (Notes, 2000): it appears at 80% of the limit ("400 characters left") and turns red past it. It counts the trimmed length, as the rule does. A screen reader hears it once typing pauses for a second, not on every key.
- **Sign-in has no client checks,** so nothing there can hint at whether an account exists. The new-password forms check the length (and, when changing your password, that it isn't your email), and that the two copies match. That last one is a form check, not a password rule: the server never sees the second copy.
- **No `maxLength` on inputs:** it would cut pasted text short without a word. The rules say how long is too long instead.

## The dashboard home

The first page after signing in: a few numbers about the current tenant, one chart, the newest audit entries, and what the background job last did. Everything on it is real data read when the page loads, nothing is sample numbers.

| Endpoint | Needs | |
| --- | --- | --- |
| `GET /api/dashboard/customers?timeZone=` | `customers.view` | Live customers, how many were added in the last 30 days, and that number per day: 30 days, oldest first, a day with none included as 0. |
| `GET /api/dashboard/activity` | `audit.view` | Audit entries in the last 7 days, when the tenant's log starts, and its newest 8 entries, in the same shape as `GET /api/audit`. |
| `GET /api/dashboard/jobs` | signed in | Each background job's last run: when, whether it succeeded, what it removed, and about when the next is due. An empty list when the app runs no jobs. |

- **One endpoint per permission, not one for the page.** Each section's rule is the same `[Authorize(Policy = ...)]` line as on every other controller, so a section you may not see is a plain `403`, not a field quietly left out of a bigger answer, and CI can check it the way it checks everything else. The page asks only for what `can()` allows, and one section failing doesn't blank the others. The cost is three small requests instead of one.
- **Days are the viewer's days.** Every other time on the page is shown in your own time zone, so the chart is too: the browser sends its zone (`?timeZone=America/Denver`), and with UTC days someone in Denver adding a customer at 6 pm would see it on tomorrow's bar. The API checks the name against the system's time zone database (an unknown one is a `400` that names the field; none means UTC), works out where each of the 30 days starts and ends in UTC (`src/Api/Dashboard/DayBuckets.cs`), and the query compares `CreatedAt` with those. That's deliberate: SQL Server's own `AT TIME ZONE` takes Windows zone names only, and wrapping the column in it would stop the index from being used. Daylight saving comes free: a day is 23, 24 or 25 hours, whatever the zone says.
- **"Added in the last 30 days" is the sum of the bars**, by construction, so the card and the chart can't disagree. "Changes in the last 7 days" is 7 times 24 hours back from now, on the database's clock, so no zone comes into it.
- **Deleted customers aren't counted**, anywhere on the page: `DeletedAt IS NULL` in both customer queries, as everywhere else.
- **The audit numbers start when the audit log did.** There's no backfill, so the response includes the tenant's first entry (`firstEntryAt`) next to where the 7 days start (`since`), and the page can say so when the log is younger than the window.
- **No caching.** Measured with 100,000 customers in one tenant (200,000 in the table) and 300,000 audit entries: the live count reads 358 pages, the 30 days 165, and the two audit numbers 7 between them, a few milliseconds each.
- **Two indexes made that true.** The audit log had no index in time order, so "the last 7 days" read the tenant's whole log (19,208 pages): `0020` adds `(TenantId, OccurredAt)`. The customer counts had an index that looked right and wasn't used, which is worth knowing about filtered indexes. An index `WHERE DeletedAt IS NULL` holds only live rows, but SQL Server doesn't conclude that a query saying `DeletedAt IS NULL` is fully answered by it: unless the column is in the index, it goes back to the table for every row, and for a big count it gives up and scans the whole table, every tenant's rows to count one tenant's (70,760 page reads and 10 seconds of CPU for the chart). `0021` rebuilds the index with `INCLUDE (DeletedAt)`. A fork's next filtered index that a count or a range reads should include its filter column from the start.

### The page

`src/Web/src/pages/Dashboard.tsx`, with its parts in `src/Web/src/dashboard/`.

- **Three cards:** Customers, Added in the last 30 days, and Changes in the last 7 days. Each is one number you'd check again next week. There's no Members card: that count rarely changes, and the Members page is one click away. One column on a phone, two across from 36rem.
- **One chart, built by hand.** Customers added per day is an SVG of 30 rectangles, an axis and a few labels (`BarChart.tsx`), with no chart library. The arithmetic (round axis steps, bar positions, which days get a label, the sentence that sums it up) is a pure module with tests, `chart.ts`. A library would start to earn its place with several chart types, stacked or multiple series with a legend, zooming, or animated transitions. Recharts and Chart.js are the usual picks, both MIT; none of those needs are here.
- **Follow a bar from the screen to the SQL:** the bar's height is `layoutBars()` in `chart.ts`, from `days[i].added`; `useDashboardCustomers` got that from `GET /api/dashboard/customers?timeZone=` with the browser's own zone; `DayBuckets.Last` turned the zone into 30 UTC ranges; and the query in `DashboardStore.CustomersAsync` counted `CreatedAt` in each range, `DeletedAt IS NULL`.
- **Not a picture only.** A sentence above the chart says what it shows ("11 customers added in the last 30 days, over 9 days."). Pointing at a day, tapping it, or moving with the arrow keys reads that day's number out below the chart as text, so nothing depends on hover. "Show as a table" has every day. The chart is drawn at the width it's given, so it never scrolls sideways; at 390 px the bars are 8 px wide.
- **Light and dark** come from the design tokens: the bars are `--accent`, the grid `--border`, the labels `--muted`. The chart has no colors of its own.
- **Recent activity** is the newest 8 audit entries in the audit page's own words and links (`src/Web/src/audit/parts.tsx` is shared by both), with a link to the whole log. Times are full dates and times in your own zone, never "2 hours ago".
- **A new tenant gets a way forward, not zeros.** With no customers, the cards and the chart give way to one panel: what this page will show, and "Add your first customer" (or, without `customers.edit`, who to ask). A tenant with customers but none added lately gets a sentence in place of a flat chart.
- **The page arrives in pieces.** The heading and the cards' frames render at once. Each of the three requests then fills in its own section, and one that fails says so in its own place, with "Try again", and leaves the others alone.
- **Sections follow permissions.** Read-only and Member see the two customer cards, the chart and the job; Admin also sees Changes and Recent activity. The page doesn't ask for what `can()` says it may not have, and the API would answer 403 if it did.
- **The job card** says when the cleanup last ran, how long it took, what it removed and about when the next run is due. A failed run says only "The last run failed": the reason is in the server's log, and the API never sends it. With sandboxes off there's no card at all.

### Background jobs

The demo sandbox cleanup (see "Demo sandboxes") is the starter's one background job. Each run used to be a log line; now it's also a row in `BackgroundJobRuns` (`sql/migrations/0019_background_job_runs.sql`), which is what the dashboard reads.

- **Why a table.** App Service can run several instances of the API, and any of them can restart. The instance that answers your dashboard request is often not the one that ran the job, and what it remembered is gone after a deploy. The database is the one thing they share.
- **One row per run**, written at the end by the instance that held the lock: job name, start and finish (the database's clock), whether it succeeded, and a JSON summary of counts (`{"tenants":2,"users":5,"rows":{"dbo.Customers":58}}`). A run that's skipped because another instance holds the lock writes nothing.
- **A failed run** is a row with `Succeeded = 0` and, in `Error`, the exception's type and SQL Server's error number (`SqlException 547`). Not the message: SQL Server's messages can quote row values. The message and the stack trace are in the log, and the API returns neither: the dashboard says only that the last run failed. If the database itself is what failed, the run can't be recorded either; then the log is the only record.
- **It doesn't grow.** Recording a run deletes all but that job's newest 100, in the same statement. Hourly, that's about four days of history, which is for whoever is looking into a failure; the dashboard needs only the last.
- **It's a global table.** No `TenantId`, no foreign key to `Users` or `Tenants`: runs belong to the app, not to a tenant. So it isn't in the Row-Level Security policy and the sandbox cleanup has nothing to remove from it, and neither check needed an exception: both look for exactly those columns. The summary holds counts only, never an id or a name, because of the next point.
- **Anyone signed in can see it.** The job is site-wide and there's no site-wide admin role to ask for. Every visitor to the demo is the audience for it, and it's the same aggregate numbers for all of them.
- **With sandboxes off** (a fork's default) the service doesn't run, the list is empty, and nothing is written.
- **Seeing a run locally:** the job runs once when the API starts, so there's always one. To watch more, start the API with `Demo__CleanupInterval=00:00:10` set.
- **Recording your own job** is one call at the end of a run and one in its `catch`: `JobRuns.RecordAsync(connection, "MyJob", startedAt, new { sent = 12 }, error, cancellationToken)` (`src/Api/Jobs/JobRuns.cs`; `SandboxCleanup` is the one to copy). Then add it to `DashboardController.Jobs`. If its summary says anything about one tenant's data, give that endpoint a permission, or give the job a tenant-owned table of its own.

## Your profile

`/profile`, from the account menu at the top right, for everyone who's signed in. It's about you, not a tenant: the same page in every tenant, and it works even if you belong to none.

- **Your name:** the display name others see on the Members page and in the audit log. One field, with the shared name rule (trimmed, required, at most 200 characters), written twice like every field rule: `src/Db/Names/NameRules.cs` and `src/Web/src/forms/nameRules.ts`, with cases in `forms/name-cases.json` that both run.
- **Your email:** shown, not editable. Changing it properly means sending a confirmation to the new address before switching, so a typo can't lock you out and nobody can move an account to an address they don't own. Email is off on the live demo and that step isn't built; a fork that sends email adds it.
- **Your tenants:** each tenant you're an active member of, with your role there. The role's name is shown as data; nothing on the page decides anything by it.
- **Change password:** a link, except for demo accounts, which have no password.

| Endpoint | Needs | |
| --- | --- | --- |
| `GET /api/profile` | signed in | Your name, email, whether you're a demo account, and your active tenants with your role in each. |
| `PUT /api/profile` | signed in | `displayName` and `loadedDisplayName` (the name you loaded). `200` with the profile; a save that changes nothing is a `200` that writes nothing. `400` with the field's message, or `409` with the profile as it is now in `current`. |

- **A name change is audited in every tenant you're in.** `Users` is global, but the audit log is per tenant, and each tenant's admins should see that a member renamed themselves. So one save writes one `Member` entry (`displayName`, old and new) in each tenant where your membership is active, and none where it's disabled. With no active membership it still saves, and writes nothing. It's all one transaction (`src/Db/Users/UserProfiles.cs`).
- **How that works under Row-Level Security, without an exemption.** A request's connection has its tenant set read-only, so it can't write into a second tenant, and one transaction can't span two connections. The rename opens a connection with no tenant (`SqlConnectionFactory.OpenWithoutTenantAsync`) and sets each of your tenants in turn before its insert, the way data migrations do; the policy still checks every insert. The tenants come from your memberships, never from the request. It's the one place in the API that changes the tenant on a connection.
- **Edit conflicts compare the name, not `RowVersion`.** `Users.RowVersion` changes on every sign-in, wrong password and lockout, and a demo account's whenever its sandbox's expiry moves, so a `RowVersion` check would report conflicts nobody caused. The page sends the name it loaded; if that isn't the stored name anymore (you changed it in another tab), the answer is `409` with the current name. The page shows it, keeps what you typed, and saving again applies it. One field doesn't need the Customers page's merge screen.
- **It shows everywhere at once.** After a save the page refetches everything it has cached: the account menu, Members, the audit log and a customer's "updated by" all read the name from `Users` when they load.

## Settings

`/settings`, in the main menu for those with `tenant.manage` (Admin). It's about the current tenant, and changes it for everyone in it. The menu link only shows with the permission; the API checks it on every request (`[Authorize(Policy = Permissions.TenantManage)]`), and anyone else gets a `403`.

- **The tenant's name:** what every member sees in the tenant switcher and at the top of most pages. The same name rule as your display name (trimmed, required, at most 200 characters), from the same two files and the same cases. Names don't have to be unique: it's a label, and the id is what identifies the tenant.
- **Audited** as a `Tenant` entry (`name`, old and new) in that tenant's log, on the request's own connection, in the same transaction. The audit page has a "The tenant" filter, and the entry links to Settings for those who can open it.
- **Edit conflicts compare the name**, like the profile's, and for a similar reason: a demo tenant's `RowVersion` moves every time its sandbox is kept alive, which is on every session check. A `409` carries the current name; the page shows it, keeps what you typed, and saving again applies it. No merge screen for one field.
- **It shows everywhere at once.** After a save the page refetches everything, so the switcher and every page's lead show the new name without a reload.
- **Demo sandboxes too.** The visitor is an Admin in "Demo", so they can rename it, and Read-only in "Other Demo", so they can't. Cleanup finds sandboxes by `IsDemo`, never by name, so a renamed one is removed all the same.

| Endpoint | Needs | |
| --- | --- | --- |
| `GET /api/settings/name` | `tenant.manage` | The current tenant's name. |
| `PUT /api/settings/name` | `tenant.manage` | `name` and `loadedName` (the name you loaded). `200` with the name; a save that changes nothing is a `200` that writes nothing. `400` with the field's message, or `409` with the name as it is now in `current`. |

**Adding a setting in a fork.** The page is a list of sections, and each section stands alone: it loads its own data, has its own form and Save button, and fails on its own. To add one, copy the name's four pieces: the section component in `src/Web/src/pages/Settings.tsx` (with a new id prefix), its block in `src/Web/src/settings/settings.ts`, its `GET` and `PUT` pair in `src/Api/Settings/SettingsController.cs`, and its store method. Then give each action a row in `endpoints.mjs`, the write a case in `audit-checks.sh`, and the rule its shared cases. A setting that needs another permission gets it on its own actions, and the page asks for that section only when `can()` allows. If the value is a new column on `Tenants`, a migration adds it as nullable or with a default, so the old code keeps running during the deploy.

## Errors, logs and health

What happens when something goes wrong, and how you find out. All of it is ASP.NET Core's own pieces; nothing was added to the Dependencies table.

### An exception nobody caught

One middleware, first in the pipeline, catches it (`src/Api/Hosting/UnhandledExceptionMiddleware.cs`). It's a `try`/`catch` you can read, not `UseExceptionHandler`, which re-runs the request through a second pipeline to build the answer.

- **The answer** is a `500` in the same ProblemDetails shape as every other error, with a `requestId`:

  ```json
  {
    "title": "Something went wrong on the server",
    "status": 500,
    "detail": "It has been logged. If you report it, include this reference: 58df542b3cc58707bad67e514250818c",
    "requestId": "58df542b3cc58707bad67e514250818c"
  }
  ```

  Never the exception: its message can quote SQL, row values and file paths.
- **The log** gets one `Error` line with the exception, the endpoint's name, and the same id.
- **The request id is the W3C trace id**, the 32 hex characters ASP.NET Core already gives every request (`Hosting/RequestId.cs`). The logger puts it on every line a request writes, as `TraceId`, next to `UserId` and `TenantId`. So nothing is generated or passed along by our code, and it's the id a tracing tool will show for the same request.
- **In the browser**, a form shows the `detail` as it does for any error, and a page that couldn't load shows "Reference:" and the id under its message (`src/Web/src/layout/ErrorReference.tsx`).
- **A request the client abandoned isn't an error.** Closing the tab, navigating away, or TanStack Query cancelling a fetch it no longer needs ends the SQL query through its `CancellationToken`, and that throws. The same middleware logs it as one `Information` line with no stack trace, so the error log stays a list of things someone should look at.
- **A bug while rendering** is caught by one error boundary around the whole app (`src/Web/src/layout/ErrorBoundary.tsx`): a message, "Reload the page", and a link home, instead of React's blank screen. The error goes to the browser's console. Nothing sends front-end errors to the server; a fork that wants that adds an endpoint with a size limit and a rate limit, or a service.

### Logs

- **JSON outside Development**, one object per line, on the console: `Timestamp` (UTC), `LogLevel`, `Category`, `Message`, the message's own named values under `State`, and `Scopes` with `TraceId`, `UserId` and `TenantId`. A log service can search any of those as a field. Development keeps readable text. It's the built-in console formatter, switched by one setting: `Logging:Console:FormatterName` is `json` in `appsettings.json` and `simple` in `appsettings.Development.json`.
- **Where they go** is the host's business, not the app's: the app writes to standard output and stops there. On App Service that's the container log (`docs/deploy-azure.md`, "Day to day").
- **Find a reported error:** search for the reference. Every line of that request has it as `TraceId`, and with OpenTelemetry on (see "Running in production") it's the trace's id too.

### Health

Three addresses, all public, all answered on any host name:

| Endpoint | Asks | Answers | For |
| --- | --- | --- | --- |
| `GET /api/health` | Is it up, can it reach the database, and which build is it? | `200` or `503`, with the status and the build stamp | People (the Health page) and the deploy, which waits for the new commit |
| `GET /api/health/live` | Is the process answering? | Always `200`. Never touches the database | Whatever restarts or replaces an instance: App Service's health check, a Kubernetes liveness probe |
| `GET /api/health/ready` | Can this instance serve a request now? | `200`, or `503` when the database can't be reached | A load balancer deciding where to send traffic, an uptime monitor |

Two probes because they have different consequences. A platform restarts an instance that fails liveness, and restarting the app doesn't fix a database, so liveness must not depend on one. A liveness probe that runs a query every minute also keeps a serverless database from ever pausing. `infra/main.bicep` points App Service's health check at `/api/health/live`.

They're controller actions next to the first one (`src/Api/Health/HealthController.cs`), not ASP.NET Core's health checks middleware: the whole of readiness is one `SELECT 1`, and this way it reads like every other endpoint.

### Settings that can't work

The API checks itself before it starts and exits with a message naming what to fix: a pending migration, Data Protection keys it can't load, half-configured email, and since step 15 its own numbers (`src/Api/Hosting/SettingsCheck.cs`). A rate limit or a session length of 0 used to start fine and fail on the first request that used it; now it's `Auth__SignInPermitLimit is 0. It must be 1 or more.` and exit code 1.

In Production it also warns, without stopping, when `CanonicalHost` isn't set or forwarded headers aren't on. Behind a proxy that ends TLS, the second one means no HSTS header, a `500` when the app tries to set a `Secure` cookie, and one rate limit shared by every visitor.

## Security headers and limits

What the API tells the browser about its pages, and the two limits on every request. Built-in pieces again: one middleware of ours, Kestrel's own body limit, and ASP.NET Core's rate limiter.

### Headers

One middleware sets them on every response, pages and API answers and errors alike (`src/Api/Hosting/SecurityHeadersMiddleware.cs`, which says what each is for):

| Header | Value | What it stops |
| --- | --- | --- |
| `Content-Security-Policy` | `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` | A script, style, image or request that isn't from this site's own files. If markup ever gets injected into a page, the browser still won't run it |
| `X-Content-Type-Options` | `nosniff` | The browser guessing a file's type, and guessing "script" |
| `X-Frame-Options` | `DENY` | Another site showing this one in a frame (the policy's `frame-ancestors` says the same; this is for older browsers) |
| `Referrer-Policy` | `no-referrer` | Telling another site which page a visitor came from |
| `Permissions-Policy` | camera, geolocation, microphone, payment and USB off | Features the app doesn't use |
| `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` | `same-origin` | Other sites holding a handle to this window, or loading its responses as their own |
| `Strict-Transport-Security` | one year, Production only | Plain HTTP. ASP.NET Core's own middleware; no `includeSubDomains` or `preload`, because a fork runs on a domain we know nothing about |

**The policy is strict because the app lets it be.** No `'unsafe-inline'`, no hashes, no nonces, no other origin:

- The one inline script the page had (it applies a saved dark theme before the first paint) is now a file, `src/Web/public/theme.js`. A hash in the policy would have to change every time the script did.
- React sets styles through the DOM, which a policy allows, and nothing here writes a `style` attribute into markup.
- Fonts are the system's, and every image is an inline SVG or the site's own favicon.

`default-src 'none'` means anything not listed is refused. When you add something new (a web font, a map, an image from a CDN, an analytics script), it won't load until you add a line for it, and that's the point: the policy is the list of what the page depends on.

**In development the browser talks to Vite, not the API**, so the dev server sends the same policy plus the three things only it needs (`src/Web/src/csp.ts`: an inline script for hot reload, `<style>` elements, and the hot-reload WebSocket). Break the policy while developing and the browser's console says so there, not after a deploy. The policy lives twice, in C# and in that file; a unit test compares them, CI compares the header itself, and the smoke test fails on any violation the browser reports.

### Limits

| Limit | Default | Setting |
| --- | --- | --- |
| Request body | 64 KB, then `413` | `RequestLimits__MaxBodyBytes` |
| Requests per signed-in user, all endpoints | 600 a minute, then `429` with `Retry-After` | `RequestLimits__UserPermitLimit`, `RequestLimits__UserWindowSeconds` |
| Sign-in attempts per address | 10 a minute | `Auth__SignInPermitLimit` |
| Password requests per address | 5 a minute | `PasswordReset__PermitLimit` |
| Demo sandboxes per address | 10 an hour | `Demo__SandboxPermitLimit` |

- **The body limit** is Kestrel's (`MaxRequestBodySize`), lowered from its default of about 30 MB: every body this API takes is a small JSON document. An endpoint that takes uploads raises its own with `[RequestSizeLimit]`.
- **The per-user limit is a ceiling, not a throttle.** A page load is a handful of requests, so nobody using the app by hand comes near 600 a minute. It's there for a script with a stolen session, or a bug in a loop, which would otherwise have the database to itself. It counts by user id, whatever address the requests come from.
- **Signed-out requests have no general limit.** The anonymous endpoints that do real work have the per-address limits above; the rest (the page, the health endpoints) are cheap. Stopping a flood before it reaches the app is the job of whatever sits in front of it, which a fork chooses.
- **The limits are per instance**, in memory. With three instances a user's real ceiling is three times higher. That's fine for limits this loose; a limit that has to be exact across instances needs shared storage, which the starter doesn't have.

## Running in production

What the starter does for you, what it gives you a switch for, and what it can't decide. The rule for which is which: if every fork needs it and CI can prove it, it's in the code; if it depends on your infrastructure, your budget or your people, it's a note here.

### In the code, proven by CI

| What | Where it's described |
| --- | --- |
| One place for unhandled exceptions, a request id on every error and log line, JSON logs | [Errors, logs and health](#errors-logs-and-health) |
| Liveness and readiness endpoints | [Health](#health) |
| A strict Content-Security-Policy and the other security headers | [Security headers and limits](#security-headers-and-limits) |
| Request size and rate limits | [Limits](#limits) |
| The API refuses to start on a pending migration, unusable keys, or a setting that can't work | [Settings that can't work](#settings-that-cant-work) |
| The API's own database login, which can't change the schema | [FAQ](#faq) |
| Deploys that migrate first, then prove the new commit is the one answering | [docs/deploy-azure.md](docs/deploy-azure.md) |
| Stopping on SIGTERM at once and cleanly, and nothing half done when it's a hard kill | [Stopping](#stopping) |

### Traces and metrics: OpenTelemetry, off until you point it somewhere

Set one environment variable and the API sends traces and metrics over OTLP (`src/Api/Hosting/TelemetrySetup.cs`):

```
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317
```

Unset, which is the default and how the live demo runs, none of it is registered: no listeners, no exporter, nothing in the background.

- **OTLP only.** It's the protocol the OpenTelemetry Collector and every tracing product accept, so there's no vendor's package here and none to remove. Where the data goes is that one variable. The exporter reads the other standard ones itself: `OTEL_EXPORTER_OTLP_HEADERS` for an API key (a secret: put it where the connection string is), `OTEL_EXPORTER_OTLP_PROTOCOL`, `OTEL_SERVICE_NAME` (default `dashboard-starter`), and `OTEL_TRACES_SAMPLER` with `OTEL_TRACES_SAMPLER_ARG`.
- **A trace is one API request:** a span for the request with its route and status, and under it a span for each SQL command and each outgoing HTTP call. Its trace id is the `requestId` on a 500 and the `TraceId` on the request's log lines, so an error report, the log and the trace are three views of one thing. The health endpoints and the page's own files aren't traced.
- **Who and where, as ids:** a signed-in request's span carries `user.id` and `tenant.id`, the same two ids as its log lines (`RequestLogScopeMiddleware`), so "which tenant are the slow requests in?" is a query in the tracing tool. Ids only: never a name or an email.
- **Each run of a background job is a trace too:** one span named for the job (`DemoSandboxCleanup`), with the run's counts and its SQL commands under it, and the run's log lines carry its trace id. Without it those commands arrive as loose spans with nothing to say which run sent them. A job of your own starts its span from `TelemetrySetup.Jobs`, like `SandboxCleanupService`.
- **Metrics:** request durations and counts, SQL command durations, outgoing HTTP, and .NET's own runtime numbers (garbage collection, thread pool, exceptions).
- **What never goes into a trace:** query string values (`?search=Redacted`), SQL parameter values (the SQL text is there, and ours only has parameter names in it), bodies, headers and cookies. The first two are the libraries' defaults; each has an `OTEL_DOTNET_EXPERIMENTAL_*` variable that turns it off, and nothing here sets them. CI sends a request with a search term to a stand-in collector and fails if the term, the password or the email address is anywhere in what arrives.
- **Every request is traced** unless you set a sampler. Fine for a small app; at volume, `OTEL_TRACES_SAMPLER=parentbased_traceidratio` and `OTEL_TRACES_SAMPLER_ARG=0.1` keeps one in ten.
- **Logs stay on the console.** They already carry the trace id, and the host collects standard output. Sending them over OTLP too would be a second copy and a second place to keep secrets out of.
- **Try it locally:** anything that speaks OTLP. The OpenTelemetry Collector and the .NET Aspire dashboard each run as one container; start one, then start the API with the variable above. To see the raw data with nothing installed, `node .github/scripts/otlp-receiver.mjs out` is the stand-in CI uses (it needs `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` and port 4318).

### Stopping

App Service stops the app with SIGTERM when it restarts, deploys, or scales in, and kills it a while later. How long it waits isn't documented for an app deployed as code: the documented setting, `WEBSITES_CONTAINER_STOP_TIME_LIMIT` (5 seconds unless raised, 120 at most), is listed for custom containers, and there are reports of scale-in sending the kill almost at once. So the starter doesn't rely on a grace period at all.

- **On SIGTERM the API stops at once**, with ASP.NET Core's own shutdown: it stops taking requests, lets the ones in flight finish (up to the host's default 30 seconds, which the platform may cut short), cancels the cleanup service, and flushes any spans not yet sent. CI sends SIGTERM to the Production API and fails unless it exits 0 within 10 seconds with no error in the log.
- **A hard kill leaves nothing half done.** Every write is one transaction, so SQL Server rolls back whatever was open when the connection died. The cleanup job deletes each tenant in its own transaction and holds its lock on a database session, which ends with the connection: the next run, on any instance, picks up where it left off. A run cut short records nothing in the job history, so the dashboard shows the last run that finished.
- **What a kill does lose:** requests in flight (the page shows "The server didn't answer", and a reload works once the app is back), and with telemetry on, the spans of the last few seconds that weren't sent yet. With one instance a restart is a short outage either way; two or more instances are what make it invisible.

### Yours to decide

These depend on things the starter can't know. Each is a decision, not an oversight, and none of them needs a code change.

- **Backups and restore.** Azure SQL takes its own backups and can restore to a point in time, to a new database name; how far back depends on the tier and a retention setting you can raise. What that doesn't give you is knowing it works. [docs/deploy-azure.md](docs/deploy-azure.md#restoring-the-database) has the commands for a rehearsal: restore to a new name, check it, time it, delete it. **We ran it on the live demo on Dec 2, 2026:** a Basic database with 7 days kept, restored to 30 minutes earlier in 1 minute 35 seconds (2 minutes 25 seconds the day before). The copy had the same 23 migrations as the original, the API's database user, and the Row-Level Security policy switched on. That's a small database of throwaway sandboxes, with no users or tenants in it at the time, so it proves the steps and what comes back, not how long yours will take. What stopped the first try wasn't the restore: nobody had the admin password, which lives only in a GitHub secret, so it had to be rotated first. Run yours before you have data you'd miss, and note two things the restore doesn't cover: pointing the app at the restored copy, and the Data Protection keys, which live in Blob Storage, not the database.
- **Where logs go, and for how long.** The app writes JSON to standard output and stops there. The live demo leaves them in App Service's container log, which is small and rotates. For search and retention, send them to a Log Analytics workspace with a diagnostic setting (the deploy guide has the snippet); that's billed by volume, which is why it isn't in the Bicep file.
- **Alerts.** Nothing pages anyone. The useful first three: `/api/health/ready` failing from an outside monitor, any `Error` log line, and the 5xx rate. All three need somewhere to send the alert, which is the part that's yours.
- **A flood of anonymous requests.** The rate limits here protect the endpoints that do work. They don't stop a volumetric attack; a CDN or web application firewall in front of the app does, and costs money.
- **More than one instance.** It works: sessions survive (shared Data Protection keys), the background job takes a database lock, no affinity cookie is needed. Two things are per instance and say so: the rate limits, and the session cache, so a removed member's access can last up to `Auth:SessionCheckSeconds` on another instance.
- **Network isolation for the database.** The Bicep file uses Azure SQL's "allow Azure services" rule and a strong login. A private endpoint is tighter and costs more; the comment in `infra/main.bicep` says where it would go.
- **Front-end errors.** A render bug shows a message instead of a blank page, and the error goes to the browser's console. Collecting those centrally means an endpoint with limits of its own, or a service.
- **Retention of the audit log**, and **secrets rotation on a schedule**: the first is in "The audit log", the second is two commands in the deploy guide's "Day to day", run when you decide.

## Testing and CI

Almost every test here runs against the real thing: the real API, a real SQL Server, and for one test a real browser. There are no mocks and no in-memory database, because the bugs this kind of app has live between the layers: a query that forgot its tenant, a role that reaches an endpoint it shouldn't, a migration that breaks the code still running. There is also no .NET test project. The API's tests are scripts that call it over HTTP the way the browser does, which keeps them readable from top to bottom and means a fork can drop any of them by deleting a file and a CI step.

### What's tested, and where

| Layer | What it covers | Where |
| --- | --- | --- |
| Front-end logic | The field rules, the three-way merge, the grid's URL state and columns, the chart's arithmetic, the audit log's wording, `can()` and the permission names, dates, the menus' arrow keys, API errors | `src/Web/src/**/*.test.ts`, next to the code. Node's own test runner: `npm test` |
| Rules the form and the API share | The same cases against both copies of each rule, message for message | `customers/rule-cases.json`, `auth/password-cases.json`, `forms/name-cases.json` (the profile's name and the tenant's); `npm test` and [`rule-cases.mjs`](.github/scripts/rule-cases.mjs) |
| The API, one feature at a time | Sign-in and lockout, password reset, roles and the last-admin rule, Customers (paging, search, every sort, conflicts, soft delete), the audit log (a display name change and a tenant rename included), the dashboard and job runs, demo sandboxes and their cleanup | [`.github/scripts/*-checks.sh`](.github/scripts): `auth`, `password`, `role`, `customer`, `audit`, `dashboard`, `sandbox` |
| The API, every endpoint at once | Permissions: each endpoint, signed out and as each role, is a 401, a 403 or let in. Tenant isolation: another tenant's id is a 404, and its rows are in none of your lists | [`endpoints.mjs`](.github/scripts/endpoints.mjs) (the table), [`permission-checks.mjs`](.github/scripts/permission-checks.mjs), [`isolation-checks.mjs`](.github/scripts/isolation-checks.mjs) |
| The database | Row-Level Security on every tenant-owned table, for both logins; the API's login can't change the schema; migrations are idempotent and an edited one is refused; seed reruns cleanly; live-row indexes include `DeletedAt`; cleanup knows every table; the permissions in the database are the ones in the code | [`rls-checks.sh`](.github/scripts/rls-checks.sh) and steps in [`ci.yml`](.github/workflows/ci.yml) |
| Upgrades | A database made by an earlier step's code, migrated by this one, with the old API still running against the new schema as it does during a deploy | Steps in `ci.yml`, one per step that changed the schema or the roles (7, 8, 11, 12, 16) |
| Production mode | The API serving the React build: deep links, real 404s, `__Host-` cookies, HSTS, the security headers on every kind of response, sandboxes and email off by default, the health probes, JSON logs | A step in `ci.yml`, with curl |
| Telemetry | Off unless its variable is set; on, traces and metrics reach a stand-in collector with the route and SQL text and without the search term, password or email | A step in `ci.yml`, with [`otlp-receiver.mjs`](.github/scripts/otlp-receiver.mjs) |
| Limits | A body over 64 KB is a `413`; a user past the per-user limit gets `429` while another user and signed-out requests carry on | A step in `ci.yml` |
| Failures | A setting that can't work stops the start; an abandoned request isn't logged as an error; with SQL Server stopped, a `500` with a request id and one matching log line, liveness `200`, readiness `503` | The last step of the `dotnet` job, which stops the database |
| The whole app, in a browser | One happy path, start to finish (below) | [`src/Web/e2e/smoke.spec.ts`](src/Web/e2e/smoke.spec.ts), with Playwright: `npm run test:e2e` |

The isolation suite runs twice in CI, the second time with the Row-Level Security policy switched off. With the policy on, a query that forgot its own `TenantId = @TenantId` still answers 404, because the policy hides the row: the test can't see the mistake. Only without the net does it show that the API's own filters hold.

### The smoke test

One test file, two paths, about five seconds:

1. Sign in as the seeded admin, switch to the tenant where it's an Admin, add a customer, edit it, find both changes in the audit log, see the dashboard count one more customer, delete it, change your name on the profile page (and back) and see the account menu follow, rename the tenant in Settings (and back) and see the tenant switcher follow, sign out.
2. "Try the demo", rename a customer, sign out. The pages are behind sign-in again, and a new demo starts from the sample data without the change.

It runs against what you run while developing: the Vite dev server in front of the API in Development, with the database from `docker compose`. Not the production build (CI checks that with curl) and never the live site. Playwright starts both servers itself, or uses the ones you already have running.

Everything on a page is found the way a screen reader finds it, by role and by label (`getByRole("button", { name: "Add customer" })`), never by CSS class or test id. A test that passes also says the control has a name, and restyling a page doesn't break it.

When it fails in CI, the run has an artifact, `e2e-test-results`, with a screenshot and a trace of the failed test: every step, the page at each one, and the network calls. Open it with `npx playwright show-trace trace.zip`.

It's one path on purpose. A browser test is the slowest and most brittle kind, and nearly everything it could check is checked faster and closer to the code by the rows above it. **Grow it into a suite when** a bug gets through that only a browser could have caught (focus, a dialog, something that depends on two pages in a row), or when you add a flow people's work depends on, such as a checkout or an import. Add the path that would have caught it, not a page-by-page tour.

### What CI runs

On every pull request, side by side:

| Check | What it is | Takes about |
| --- | --- | --- |
| `dotnet` | Builds with warnings as errors, then every API, database and upgrade check above, in one job against one SQL Server | 5.5 min |
| `web` | ESLint, Prettier, `npm test`, type-check and build | 30 s |
| `e2e` | The smoke test | 1.5 min |
| `codeql (csharp)`, `codeql (javascript-typescript)`, `codeql (actions)` | Code scanning (see "Security checks") | 1.5 min |
| `PR description has no TODO` | The description is finished: no TODO, no unchecked box. Skipped for Dependabot's pull requests | 5 s |

On `main`, the same checks run again on the merged commit, and when `dotnet`, `web` and `e2e` pass, `deploy` ships it: build, migrate, the API's login, app settings, zip deploy, then a health check that has to see the new commit answering (see "Deploying"). Once a week CodeQL runs on unchanged code, and Dependabot opens its update pull requests, which go through the same checks.

**Required on `main`:** `dotnet`, `web`, `e2e`, the three `codeql` checks, and `PR description has no TODO`, with the branch up to date.

**Forked the starter?** Required checks are a repository setting, and settings don't come with a fork. Until you set them, a pull request can merge with a failing check. In your fork: **Settings > Rules > Rulesets > New branch ruleset**, target the default branch, turn on "Require a pull request before merging" and "Require status checks to pass", and add the checks above by name (they appear in the list after their first run).

**Dependabot watches** NuGet packages, npm packages (Playwright included; the browser it downloads follows its version), the GitHub Actions the workflows use, and the .NET SDK version in `global.json`. It doesn't watch the SQL Server image, which is named in `docker-compose.yml` and twice in `ci.yml` and has to change in all three together.

### Adding a test when you add something

- **An endpoint:** a row in [`endpoints.mjs`](.github/scripts/endpoints.mjs) saying what it needs and whose rows it works on. CI fails without it. If it takes an id, both suites now cover it. If it returns a tenant's rows, add a check to `lists` in `isolation-checks.mjs`.
- **A permission:** the constant in `Permissions.cs`, a migration granting it, the name in `src/Web/src/auth/can.ts` (a test compares the two files), and the role lists at the top of `permission-checks.mjs`. The suite fails until an endpoint row needs it.
- **An entity (a tenant-owned table):** its lines in the Row-Level Security script and its place in `SandboxCleanup`; CI and the API's startup check fail without them. Then rows in `endpoints.mjs`, a case in `audit-checks.sh` if its writes are audited, and its own `<entity>-checks.sh` for what's particular to it. Copy the parts of `customer-checks.sh` that apply.
- **A field rule:** both copies of the rule, and a case in the shared JSON file.
- **Logic in the front end:** a pure module with no imports and a `*.test.ts` next to it. If the logic sits in a component, move it out first.

### Running it locally

There isn't one command for everything, and it's worth knowing why: the `dotnet` job is a sequence that starts from an empty database and where later checks use what earlier ones left behind. CI is the place that runs it whole. Locally, there are three levels:

```
# 1. No database needed: seconds.
dotnet build
cd src/Web
npm run lint && npm run format:check && npm test && npm run build

# 2. The smoke test. Needs the database from "Getting started" (docker compose up, migrate, seed).
npx playwright install --only-shell chromium     # once, and after a Playwright update
npm run test:e2e

# 3. One API check, against the API you have running. Each script's first lines say
#    which users it expects and how to start it.
BASE=http://localhost:5080 node .github/scripts/permission-checks.mjs
```

The `.mjs` checks need only Node. The `.sh` ones need bash, curl, `jq` and Docker (on Windows: Git Bash, with the two settings named at the top of each script).

### What isn't tested, on purpose

- **No coverage target, and no badge.** A number rewards tests that execute lines over tests that would catch a bug. The question asked here was "what would a fork expect to be safe?", and the answer is the table above.
- **No snapshot tests.** A snapshot fails on every change to the markup and says nothing about whether the change was wrong, so it gets updated without being read.
- **No tests of React components on their own.** That needs a browser stand-in (jsdom) and a testing library, two dependencies, to test markup. The logic is kept out of components and tested as plain functions; the components are covered only by the smoke test's one path.
- **No load or performance tests.** The Customers list was measured by hand with 100,000 rows (migrations 0021 to 0023 have the numbers). Nothing reruns that.
- **No screen reader pass yet.** The smoke test finding controls by role and name is a floor, not a review with a real screen reader.
- **One browser.** Chromium only.
- **Not the real email service.** Tests read the files Development writes to `.dev-mail/`. `ResendEmailSender` is one POST, and the deploy checks the sender's DNS records, but no test sends a real email.
- **Not the deploy itself.** It's proven by running: the health check after each deploy has to see the new commit.

### When to add an xUnit project

The scripts work because this app's logic is mostly "run this query for this tenant", which is only worth testing against a real database. Add a test project when you have logic that isn't:

- **Domain rules with many cases**, such as pricing, proration, scheduling or a state machine. Hundreds of cases through HTTP are slow and hide the rule being tested; as unit tests they run in milliseconds and read like a specification.
- **Code that's hard to reach from outside**: a retry policy, a parser, date arithmetic around daylight saving.
- **A background job's decisions**, apart from the job running.

Start with xUnit and nothing else, test the pure classes directly, and leave the scripts to do what they do. If you reach for `WebApplicationFactory` and a fake database to test an endpoint, that's a sign the test belongs with the scripts.

## Code conventions

Mostly style, written down so contributors know what to expect. Enforced by `.editorconfig`, ESLint, and Prettier rather than code review.

- **2-space indentation everywhere**, spaces not tabs: C#, TypeScript, SQL, JSON, YAML. Yes, the .NET default is 4. Two is on purpose.
- **Braces always.** No single-line `if` statements, in C# or TypeScript.
- **Prefer early returns over nesting.** Guard clauses at the top of a method instead of wrapping the body in an `if`. If you're indented 14 levels deep, the indent width isn't the problem.
- **Brace placement** follows each language's default: own line in C#, same line in TypeScript.
- **C#:** a classic `Program` class with `Main` (no top-level statements), implicit usings off so every file lists its own `using` lines, file-scoped namespaces, and nullable reference types on.
- **Front end:** standard Prettier formatting, with ESLint enforcing braces.
- **Mobile first.** The base CSS targets a phone, and `min-width` media queries add the larger layouts. Every screen has to work at 390 px wide without the page scrolling sideways; wide content like data grids scrolls inside its own container. Touch targets are at least 44 px, and nothing is reachable only by hover.
- **Logging:** the built-in `Microsoft.Extensions.Logging` with the console provider. Always inject `ILogger<T>`, so every message is tagged with the class that wrote it. Write message templates with named placeholders, `_logger.LogInformation("Applied {Migration}", name)`, never string interpolation: interpolation loses the named values and builds the string even when that log level is off. The build enforces this (rule CA2254). Never log secrets: passwords, connection strings, tokens, cookies. Every request's lines carry its trace id, user id and tenant id; outside Development the output is JSON (see "Errors, logs and health"). The Db runner is a command-line tool, so it prints its results with `Console` directly; that's output, not logging.

## Dependencies

Every package is code someone else wrote that we have to keep up to date and trust, so the default is what's already there: .NET and ASP.NET Core, the browser's own APIs, and React. A library has to earn its place through **necessity** (there's no built-in way to do it), **safety** (it closes a security hole), or a **real gain in correctness** (Dapper: hand-written row mapping is repetitive, error-prone code). Saving a few lines isn't enough on its own.

It's a principle, loosely held: it guides the decision, it doesn't rule out good libraries. Each new dependency is justified in the pull request that adds it and listed here.

| Package | Where | Why it's here |
| --- | --- | --- |
| `Dapper` | API, Db runner | Maps query results to C# objects. Hand-written row mapping (column names as strings, casts, null checks) is repetitive code that breaks quietly. Dapper does only that; the SQL stays ours. |
| `Microsoft.Data.SqlClient` | API, Db runner | The SQL Server driver. .NET doesn't ship one; this is Microsoft's. |
| `Konscious.Security.Cryptography.Argon2` | API, Db runner | Argon2id password hashing. .NET has no built-in Argon2, and the built-in alternative (PBKDF2) isn't memory-hard, so a GPU can try passwords far faster. Earns its place on safety. It does the algorithm only; the salt, the PHC format, constant-time comparison, and rehashing are our code (`src/Db/Passwords`). Checked against the reference implementation (argon2-cffi) in both directions. |
| `Azure.Extensions.AspNetCore.DataProtection.Blobs` | API | Keeps the Data Protection keys (which encrypt the sign-in cookie) in Azure Blob Storage, so a deploy or restart doesn't sign everyone out. Only used when `DataProtection__BlobUri` is set. |
| `Azure.Extensions.AspNetCore.DataProtection.Keys` | API | Encrypts those keys with a Key Vault key that never leaves the vault, so a copy of the blob alone is useless. Safety. |
| `Azure.Identity` | API | Lets the app sign in to Storage and Key Vault with its managed identity, so no storage key or secret sits in its settings. |
| `OpenTelemetry.Extensions.Hosting` | API | Starts and stops OpenTelemetry with the app. .NET produces traces and metrics itself (`Activity`, `Meter`); what it doesn't have is anything that sends them anywhere. Necessity. Only registered when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. |
| `OpenTelemetry.Exporter.OpenTelemetryProtocol` | API | Sends them with OTLP, the one protocol every tracing product and the OpenTelemetry Collector accept, so the app never names a vendor. |
| `OpenTelemetry.Instrumentation.AspNetCore` | API | Turns each request into a span with the route and status, with query string values redacted. |
| `OpenTelemetry.Instrumentation.Http` | API | Spans for outgoing HTTP calls: the email service, Azure storage. |
| `OpenTelemetry.Instrumentation.SqlClient` | API | A span per SQL command with its text, which is where a slow request's time usually is. Parameter values are not recorded. |
| `react`, `react-dom` | Front end | The UI library the front end is built on. |
| `react-router` | Front end | Client-side routing: the URL changes and the right page renders without a reload, and back, forward, and deep links work. The browser has no built-in way to do that for a single-page app. We use only the declarative parts (`BrowserRouter`, `Routes`, `Route`, `NavLink`), not its data loaders or framework mode, so data fetching stays in our own code. |
| `@tanstack/react-query` | Front end | Server data: caching, sharing one request between components, and re-checking when the tab regains focus. Doing that by hand with `useEffect` is where stale data, double requests, and missed cancellations come from, so this is a gain in correctness. It sits on a plain `fetch` client (`src/Web/src/api.ts`), with one hook per resource. |
| `@tanstack/react-query-devtools` | Front end, dev | A panel that shows what is cached and why. Loaded in development only; a production build leaves it out. |
| `vite` | Front end, dev | Dev server (including the `/api` proxy) and production bundler. |
| `@vitejs/plugin-react` | Front end, dev | Lets Vite compile JSX and reload components in place while you edit. |
| `typescript` | Front end, dev | Type checking; `npm run build` fails on type errors. Pinned to 6.0.x until `typescript-eslint` supports TypeScript 7. |
| `@types/react`, `@types/react-dom` | Front end, dev | Type definitions for React. |
| `@types/node` | Front end, dev | Types for `vite.config.ts`, which runs in Node, not the browser. Kept on the same major as the Node version CI uses (24), so the types only describe APIs that version has. |
| `eslint`, `@eslint/js` | Front end, dev | Linting, with ESLint's recommended JavaScript rules. |
| `typescript-eslint` | Front end, dev | Lets ESLint read TypeScript and adds TypeScript-aware rules. |
| `eslint-plugin-react-hooks` | Front end, dev | Catches broken hook usage and missing effect dependencies, which are real bugs, not style. |
| `eslint-plugin-react-refresh` | Front end, dev | Warns when a file's exports would stop Vite's in-place reload from working. |
| `globals` | Front end, dev | Tells ESLint which browser globals exist (`window`, `document`), so they aren't flagged as undefined. |
| `prettier` | Front end, dev | Formatting, so style never comes up in review. Pinned to an exact version, because formatting can change between releases. |
| `eslint-config-prettier` | Front end, dev | Turns off ESLint rules that would fight Prettier's formatting. |
| `@playwright/test` | Front end, dev | Drives a real browser for the one end-to-end smoke test (`src/Web/e2e`). Nothing built in can do that: Node's test runner has no browser, and the bugs this test is for (the pieces not working together) only show in one. Apache-2.0, from Microsoft. About 19 MB of packages, plus a headless Chromium it downloads separately (about 100 MB compressed, cached in CI and outside the repo). Test tooling only: nothing of it is in the build. |

"Dev" packages are build and editor tooling; they aren't shipped to the browser.

**Services, not packages.** Password reset emails go through [Resend](https://resend.com). It's a service the API calls over HTTP, not a package: one POST with a plain `HttpClient` (`src/Api/Email/ResendEmailSender.cs`), so there's no SDK to keep up to date. It only runs when its settings are present, and swapping it for another service means writing one class that implements `IEmailSender`.

`src/Web/package.json` also has one `overrides` entry: it forces `minimatch` (the glob matcher inside ESLint and `typescript-eslint`) up to 11.0.4, because 10.x has a denial-of-service bug ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)) and those packages still ask for 10.x. It's dev tooling only, and lint was checked against it. Remove the override once ESLint and `typescript-eslint` depend on minimatch 11 themselves.

## What's included

The 80% every dashboard app needs on day one:

- [x] Solution layout: front end, API, and database projects in one repo
- [x] Local dev environment with Docker Compose and seeded data
- [x] App shell: sidebar navigation, top bar with tenant switcher, responsive layout, light and dark themes
- [x] Authentication: sign in and sign out, lockout, and a private demo sandbox for every visitor
- [x] Password reset and change password
- [x] Tenants: one account across tenants, tenant-scoped data, Row-Level Security
- [x] Users, roles, and permissions, enforced on both API and UI
- [x] A reusable data grid with server-side paging, sorting, and filtering
- [x] CRUD example module showing the end-to-end pattern, including edit conflicts
- [x] Forms with shared validation rules
- [x] Settings and user profile pages
- [x] Audit log of who changed what
- [x] Dashboard home with KPI cards and a chart, from real data
- [x] Error handling, logging, and health checks
- [x] Automated tests for API and UI
- [x] CI pipeline and a documented deployment path, with a live demo deployed on every merge

Not included, on purpose: billing, a plugin system, a mobile app, and invites (adding a member by email). Each is a real need, and each depends on decisions a fork should make for itself. Invites are the first feature that would email an address someone typed in, so they need spam protection designed in from the start.

## How we work

This repo uses [GitHub flow](https://docs.github.com/en/get-started/using-github/github-flow):

1. Branch off `main` for every change, including docs. Name branches by area or step, such as `step-2/solution-layout` or `docs/readme-fix`.
2. Open a pull request. The description explains what changed and why, since PRs double as the record behind each blog post.
3. Once CI exists, its checks must pass before merging.
4. Squash merge, so `main` gets one clean commit per PR, then delete the branch.

`main` is protected: no direct pushes, no force pushes.

> **Why the change?** The first few commits went straight to `main`. With one person on the project, branches and PRs aren't strictly necessary. They're still a good habit: a protected `main` keeps you from pushing a half-finished change or a broken build where everything else depends on it, and a PR gives you one last look at the diff before it lands. And if you work on a team, which most of us will, you won't be committing straight to `main`, or at least you shouldn't be. This is also a starter other people will fork, so it should show the workflow worth copying. We noticed early and switched before any real code landed. PR #1 was the first one under the new rules.

## Building in public

Each milestone above gets its own post covering what was built, the tradeoffs, and what I'd do differently.

**Every post gets a release.** When a post's pull requests are merged, `main` is tagged `v0.N` to match the post number, with a GitHub Release that links to the post and lists its PRs. Check out the tag to see exactly the code the post describes. The closing post, 17, is tagged `v1.0` instead of `v0.17`.

| # | Post | Release | Status |
| --- | --- | --- | --- |
| 1 | [Why build another dashboard starter?](https://mvmorten.com/projects/dashboard-starter/why-another-dashboard-starter) | [v0.1](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.1) | Published |
| 2 | [No magic: repo structure and local dev setup](https://mvmorten.com/projects/dashboard-starter/no-magic) | [v0.2](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.2) | Published |
| 3 | [Ship Early, Ship Often: Deploying to Azure Before the First Feature](https://mvmorten.com/projects/dashboard-starter/ship-early-ship-often) | [v0.3](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.3) | Published |
| 4 | [The App Shell: A Sidebar, a Top Bar, and Three Dependencies](https://mvmorten.com/projects/dashboard-starter/the-app-shell) | [v0.4](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.4) | Published |
| 5 | [Signing In: Our Own Auth, and the Deploy It Broke](https://mvmorten.com/projects/dashboard-starter/signing-in) | [v0.5](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.5) | Published |
| 6 | [Password Reset: Tokens, Timing, and an Email Service on Its Way Out](https://mvmorten.com/projects/dashboard-starter/password-reset) | [v0.6](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.6) | Published |
| 7 | [Roles and Permissions: Check What, Not Who](https://mvmorten.com/projects/dashboard-starter/roles-and-permissions) | [v0.7](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.7) | Published |
| 8 | [Demo Sandboxes: A Private Copy for Every Visitor](https://mvmorten.com/projects/dashboard-starter/demo-sandboxes) | [v0.8](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.8) | Published |
| 9 | [The CRUD Module: Customers, Row-Level Security, and a Three-Way Merge](https://mvmorten.com/projects/dashboard-starter/the-crud-module) | [v0.9](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.9) | Published |
| 10 | [The Data Grid: Sorting, Filters, and Columns, Built by Hand](https://mvmorten.com/projects/dashboard-starter/the-data-grid) | [v0.10](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.10) | Published |
| 11 | [Forms Without a Form Library](https://mvmorten.com/projects/dashboard-starter/forms) | [v0.11](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.11) | Published |
| 12 | [Who Changed What: The Audit Log](https://mvmorten.com/projects/dashboard-starter/audit-log) | [v0.12](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.12) | Published |
| 13 | [The Dashboard Home](https://mvmorten.com/projects/dashboard-starter/dashboard-home) | [v0.13](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.13) | Published |
| 14 | [Testing Against the Real Thing](https://mvmorten.com/projects/dashboard-starter/testing) | [v0.14](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.14) | Published |
| 15 | [Before Real Users](https://mvmorten.com/projects/dashboard-starter/before-real-users) | [v0.15](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.15) | Published |
| 16 | [Two Small Pages, and the Rules They Bent](https://mvmorten.com/projects/dashboard-starter/profile-and-settings) | [v0.16](https://github.com/mvmorten/dashboard-starter/releases/tag/v0.16) | Published |
| 17 | [Mission Accomplished: Version 1.0](https://mvmorten.com/projects/dashboard-starter/version-1) | [v1.0](https://github.com/mvmorten/dashboard-starter/releases/tag/v1.0) | Published |

## Getting started

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download) (current LTS), [Node.js](https://nodejs.org/) (current LTS; at least 22.22, because React Router 8 requires it), and [Docker Desktop](https://www.docker.com/products/docker-desktop/).

From the repo root:

```
cp .env.example .env                       # local dev settings (gitignored)
docker compose up -d --wait                # start SQL Server and wait until it's ready
dotnet run --project src/Db -- migrate     # create the database and schema
dotnet run --project src/Db -- seed        # add sample tenants and a local account (Development only)
dotnet run --project src/Api               # API on http://localhost:5080
```

Then, in a second terminal:

```
cd src/Web
npm install
npm run dev                                # front end on http://localhost:5173
```

Open <http://localhost:5173> and either click **Try the demo**, which makes you a private sandbox just like the live demo, or sign in with the local account: **`admin@example.com`**, password **`LocalDevOnly!Admin1`**. Like the SQL Server password in `.env.example`, that password is for your laptop only; `seed` refuses to run anywhere but Development. The local account is a Member in Acme Corporation and an Admin in Globex Industries; switch between them from the top bar. The Health page shows three green checks: the front end, the API, and the database, with the schema version the database is on.

![The health check page: front end, API, and database all ok, with the SQL Server version and schema version 0004_security_schema.sql](docs/images/health-check.png)

What just happened:

- **Docker** runs SQL Server 2025 only, on port 1433, with its data in a named volume (`sqlserver-data`) so it survives restarts.
- **`migrate`** creates the `DashboardStarter` database if it's missing, runs any new scripts in `sql/migrations`, then reruns everything in `sql/programmable`. It prints `applied`, `skipped`, or `failed` for each file. Run it as often as you like; the second run skips everything.
- **`seed`** runs the scripts in `sql/seed` (two sample tenants, Acme Corporation and Globex Industries, and a dozen sample customers in each, added only while a tenant has none), then creates the local account, `admin@example.com`, with the password above (`src/Db/Users/LocalAccount.cs`). Running it again changes nothing. It refuses to run outside Development. (Seeded in step 7? `migrate` retires the old shared demo account, `guest@example.com`, and the API's cleanup removes it at startup. Seeded before step 7? The old `demo@example.com` is still there. It's harmless; `docker compose down -v` starts over without it.)
- **The API** checks at startup that no migrations are pending. If one is, it refuses to start and tells you to run `migrate`. It never changes the schema itself.
- **The front end** runs on the Vite dev server, which forwards `/api` to the API, so the browser only ever talks to one origin.

**More users.** There's no sign-up page yet; accounts are made with the Db runner, which prompts for the password without showing it:

```
dotnet run --project src/Db -- create-user --email ann@example.com --name "Ann Example" --tenant "Acme Corporation"
dotnet run --project src/Db -- set-password --email ann@example.com     # also signs out her other sessions
dotnet run --project src/Db -- set-role --email ann@example.com --tenant "Acme Corporation" --role Admin
```

`create-user` makes the membership a Member unless you add `--role Admin` or `--role Read-only`. `set-role` changes it later; it's also how a fresh deployment gets its first admin, since nobody can use the Members page to promote themselves. Like the Members page, it refuses to leave a tenant with nobody who can manage members.

A password is 12 to 128 characters and can't be the account's own email; there are no rules about digits or symbols, following current NIST guidance. The API and the Db runner check the same rules (`src/Db/Passwords/PasswordRules.cs`).

**Password reset emails, locally.** In Development nothing is sent: each email is written as a text file to `.dev-mail/` at the repo root (gitignored). Click "Forgot password?" on the sign-in page, enter `admin@example.com` or an account you made with `create-user` (demo sandboxes never get one), then open the newest file in `.dev-mail/` and follow its link. Links work once, for 30 minutes. Signed in, you can change your password from the account menu in the top bar.

**Email on a deployed copy** is off until you set it up: the sign-in page hides "Forgot password?" and nothing is sent. Turning it on takes a Resend account, a sending subdomain with a few DNS records, and two settings (`Email__From`, `Email__ResendApiKey`); the walkthrough is step 7 of [docs/deploy-azure.md](docs/deploy-azure.md). Reset links are built from the `CanonicalHost` setting, never from the request, so a forged `Host` header can't point a link at someone else's site.

`--tenant` takes a tenant's id or name; run `create-user` again with another tenant to add a second membership. Passwords are never accepted as arguments, which would end up in your shell history. For scripts, pipe the password in and add `--password-stdin`.

**Testing as Production?** Use `dotnet run --no-launch-profile` for both the API and the Db runner. Without it, `dotnet run` applies the project's launch profile, which sets the environment to Development whatever you set yourself.

**Using VS Code?** The repo includes launch configurations (Run and Debug, or F5): `API`, `Db: migrate`, `Db: seed`, `Web (Chrome)`, and `API + Web` for the whole app. They do the same as the commands above, with the debugger attached. You still start SQL Server with `docker compose up -d --wait` and run `npm install` in `src/Web` once. The .NET configurations need the C# extension (`ms-dotnettools.csharp`); VS Code offers to install it.

**Debugger stops on `TaskCanceledException`?** That's a request the browser gave up on, such as a health check when you leave the page: the API passes the request's cancellation token to every query, so the query stops and `UnhandledExceptionMiddleware` logs it as an abandoned request. Nothing is wrong. The debugger stops because the exception leaves your code before the middleware catches it. Press Continue, or untick **User-Unhandled Exceptions** in the Breakpoints panel of Run and Debug (it appears while the API is being debugged).

**Changed the password in `.env`?** The API and the Db runner use the password from `.env.example` by default. If you change it, set your connection string as an environment variable in the terminal you run them from.

Bash or zsh (macOS, Linux, Git Bash):

```bash
export ConnectionStrings__Default='Server=127.0.0.1,1433;Database=DashboardStarter;User Id=sa;Password=<your password>;Encrypt=True;TrustServerCertificate=True'
```

PowerShell (Windows):

```powershell
$env:ConnectionStrings__Default = 'Server=127.0.0.1,1433;Database=DashboardStarter;User Id=sa;Password=<your password>;Encrypt=True;TrustServerCertificate=True'
```

Use single quotes, as shown, so characters like `!` and `$` in the password are taken literally. Either way, the variable lasts until you close that terminal.

For the API you can use a user secret instead: `dotnet user-secrets set "ConnectionStrings:Default" "<connection string>" --project src/Api`.

**Already have a SQL Server?** Set `ConnectionStrings__Default` to point at it and skip Docker. That works, but Docker is the supported path. If something else already uses port 1433, change the port on the left of `"1433:1433"` in `docker-compose.yml` and in your connection string.

**On an Apple Silicon Mac?** SQL Server's container image is built for Intel, so turn on "Use Rosetta for x86_64/amd64 emulation" in Docker Desktop's settings before starting it. It runs a little slower than native, which doesn't matter for development. If a new terminal says `docker: command not found` after installing Docker Desktop, it hasn't put its command line tools on your PATH: choose **System** under Settings > Advanced, or add `/Applications/Docker.app/Contents/Resources/bin` to your PATH.

**Docker Desktop licensing:** free for personal use, education, and small businesses. Larger companies need a paid subscription, so check before installing it on a work machine.

**Start over with an empty database:** `docker compose down -v` deletes the container and its volume. Then run the steps again from `docker compose up`.

### Repo layout

```
/sql                 schema scripts (see "Schema scripts" above)
/src/Db              the Db runner: `migrate`, `seed`, `app-user`, and the account commands (`create-user`, `set-password`, `set-role`)
/src/Api             ASP.NET Core Web API (controllers)
/src/Web             React + TypeScript front end (Vite); e2e/ has the browser smoke test
/infra              Bicep for the Azure resources (see docs/deploy-azure.md)
/docs                deployment guide, and screenshots used in this README
/.vscode             launch configurations for VS Code (optional)
docker-compose.yml   SQL Server for local development
```

### Checks

The same checks run in CI on every pull request:

```
dotnet build                 # warnings are errors, including code style from .editorconfig
cd src/Web
npm run lint                 # ESLint
npm run format:check         # Prettier (npm run format to fix)
npm test                     # unit tests, with Node's test runner
npm run build                # type-check and build
```

CI runs a good deal more than that against a real SQL Server and a real browser: every API, database and upgrade check, and one end-to-end smoke test. What each covers, how to run them locally, and how to add one are in [Testing and CI](#testing-and-ci).

### Security checks

Free GitHub features, so none of them add a dependency to the project:

- **CodeQL** (`.github/workflows/codeql.yml`) reads the C#, TypeScript, and workflow files on every pull request and once a week, looking for security bugs like SQL injection and XSS. Findings show up on the PR and in the Security tab.
- **Dependabot** (`.github/dependabot.yml`) opens a weekly PR per ecosystem (NuGet, npm, GitHub Actions, and the .NET SDK version in `global.json`) with minor and patch updates grouped, plus immediate PRs for known advisories. Every update goes through CI like any other change. Major versions of `typescript`, `@types/node`, `react-router`, and the .NET SDK are ignored and bumped by hand after reading their upgrade notes, because a major can pass CI and still be wrong for this project (the reasons are in `dependabot.yml`).
- **Secret scanning with push protection** blocks a push that contains something that looks like a key or password.
- **Private vulnerability reporting**: how to report a problem is in [SECURITY.md](SECURITY.md).

Changes that touch auth, tenant filtering, SQL, or the workflows also get a `/security-review` pass with Claude Code before the PR opens (see `CLAUDE.md`).

**Forked the starter?** The workflow files come with you, but the GitHub settings don't. In your fork, go to **Settings > Advanced Security** and turn on Dependabot alerts, Dependabot security updates, secret scanning, push protection, and private vulnerability reporting, then update the contact details in `SECURITY.md`. Leave CodeQL's "default setup" off: the workflow file already runs CodeQL, and GitHub rejects its results while default setup is on.

### Deploying

Every merge to `main` deploys to Azure once CI passes: the React build is served by the API from one App Service, the database is Azure SQL, and the pipeline runs `migrate` before the new code goes out. The one-time setup (Azure resources from Bicep, passwordless sign-in for GitHub, secrets, and an optional custom domain) is in [docs/deploy-azure.md](docs/deploy-azure.md). Forks skip the deploy until they set it up.

## FAQ

**Why not Entity Framework Core?**
We want every query to be SQL you can read, tune, and run yourself. Dapper maps results to objects and otherwise stays out of the way: no generated SQL, no change tracking to reason about. Schema changes are plain SQL scripts instead of migrations generated from C# models.

**Why not stored procedures?**
This project is for developers who want to understand the whole stack, not a data layer owned by a DBA. Procedures have their place, but putting every query in one splits each feature across two places and two deployments, which is a maintenance headache in a codebase meant to be easy to follow. Two common objections: parameterized queries get their execution plans cached and reused just like procedures do, and it's parameters, not procedures, that prevent SQL injection. If your team has a DBA who owns the database and reviews every query, procedures can be the right call there.

**Why one shared database instead of one per tenant?**
A database per tenant sounds safer, but it multiplies the work: every migration runs N times, schemas drift, a deploy can half-succeed, and reporting across tenants means querying every database. Before accepting that requirement, ask what it's really protecting against. Data leaking between tenants is handled by Row-Level Security. The honest weak spot of a shared database is restoring a single tenant from backup, which takes work. Legal data-residency rules are a real reason to split, but by region, not by tenant.

**Why `int` keys instead of GUIDs?**
They're 4 bytes instead of 16 in every index and foreign key, don't fragment the clustered index, and are easy to read when debugging. "Guessable IDs" are only a problem without authorization: every request here is permission-checked and tenant-scoped, so guessing the next ID gets you a not-found. Gaps in the numbers after a restart are normal; IDs aren't row counts.

**Why controllers instead of minimal APIs?**
Controllers are time-tested and come with a structure everyone recognizes: one class per resource, with routes and authorization visible on the class and its methods. Minimal APIs are leaner, but in a large app every team ends up inventing its own way to organize them. Minimal APIs do support native AOT, which controllers don't, but that matters for serverless and tiny containers, not a dashboard app.

**Why not ASP.NET Core Identity?**
It does a lot you can't easily see, which makes it hard to trace why it behaves the way it does, and its built-in UI is Razor Pages, which a React app doesn't use. We use ASP.NET Core's cookie authentication and authorization directly, with our own user tables. Lockout, password reset tokens, and signing out other sessions after a password change are each a small amount of code you can read.

**Why not JWT?**
Cookies, because the only client is a browser on the same site. An `HttpOnly` cookie can't be read by JavaScript, so a script injection bug can't steal the session, and a session can be revoked immediately. CSRF is handled with `SameSite` cookies and antiforgery tokens. If you add a mobile app or a public API, add token auth for those clients alongside the cookies.

**Why are the cookie names different locally?**
Deployed, the sign-in and antiforgery cookies are named `__Host-ds-auth`, `__Host-ds-af`, and `__Host-ds-xsrf`, and always `Secure`. The `__Host-` prefix makes the browser reject the cookie unless it's Secure, set for the whole site, and tied to this one host name, so no subdomain can plant or overwrite it. Locally the front end runs on plain `http://localhost` through the Vite proxy: ASP.NET Core's antiforgery refuses a non-HTTPS request when its cookie must be Secure, and Safari won't keep Secure cookies on `http://localhost` at all. So in Development only, the names lose the prefix (`ds-auth`, `ds-af`, `ds-xsrf`) and `Secure` follows the request. It's one place in the code, `src/Api/Auth/AuthCookies.cs`, and CI checks the deployed names and flags.

**Why is there Azure code in the app?**
Only for one thing: the keys that encrypt the sign-in cookie. They have to outlive a deploy, or every deploy signs everyone out, and they're worth protecting, because whoever has them can forge a session for any user. On Azure they live in Blob Storage, encrypted by Key Vault, reached with the app's managed identity (`src/Api/Hosting/DataProtectionSetup.cs`). Without its two settings the app uses ASP.NET Core's local default, so it still runs anywhere; a fork hosted elsewhere swaps in that platform's equivalent.

**Why Resend for email, and not Azure's own email service?**
The plan was Azure Communication Services Email, reached with the app's managed identity, so there'd be no key to keep. It wasn't available to us, so step 6 uses Resend: one HTTP call, a sending-only API key restricted to one domain, and nothing tied to Azure, so the "one Azure-specific piece" above stays one. The key lives where the other secrets do (the GitHub `demo` environment and App Service settings) and never in a log. Any other service fits behind `IEmailSender`.

**Why do reset links put the token after a `#`?**
The part of an address after `#` (the fragment) never leaves the browser, so the token can't end up in a server's access log or a proxy along the way. The reset page reads it, then removes it from the address bar. Only a SHA-256 hash of the token is stored, so someone who can read the database still can't use it. Links work once, for 30 minutes, and asking for a new one cancels the old one.

**Why Argon2id for passwords?**
It's OWASP's first recommendation. It's memory-hard, so each guess costs memory as well as CPU, which takes away most of an attacker's GPU advantage. Hashes are stored with their settings, so the settings can be raised later and users are rehashed automatically when they sign in.

**Why doesn't the API run migrations on startup?**
A database that changes because you started the app is hidden behavior. You run the migrate command on purpose, and you see exactly which scripts it applied.

**Why a sandbox per visitor instead of a shared demo account?**
A shared account with a published password can't be allowed to change anything that matters: anyone could lock out the next visitor, demote the only admin, or leave something offensive for everyone after them. So step 7's demo showed an admin's controls switched off, which demonstrates very little. A sandbox per visitor costs a few rows and a cleanup job, and every visitor gets the real app. The cleanup also earned its place as the starter's example of background work.

**Why does the demo cleanup run in the API, not in a scheduled GitHub Action?**
It's data work, not schema work, so it fits the API's own database login, and it needs no extra secret, firewall rule, or schedule outside the app. Running in the app also shows forks how background work is done in ASP.NET Core: a `BackgroundService` with a `PeriodicTimer`, and a database app lock so several instances don't do the same work at once.

**Why does the API have its own database login?**
So "the API never changes the schema" is enforced by SQL Server, not just promised by our code. The deploy pipeline runs `migrate` with an admin login. The API connects as a separate login in the `app_runtime` role, which can read and write data but can't create, alter, or drop anything. If the API is ever compromised, the attacker gets the same limits. `dotnet run --project src/Db -- app-user` creates or updates that login.

**Why Azure?**
It's the natural home for a .NET and SQL Server app, and App Service plus Azure SQL means no servers or containers to manage. Settings come from environment variables, and the app runs anywhere .NET and SQL Server do. The one Azure-specific piece is where the cookie encryption keys are kept (see above), and it switches off without its settings. Email goes through Resend over plain HTTP, so it works the same from any host. Azure is the one deployment path we document and test, the same way Docker is the one local setup.

**Why Docker for the database?**
It's the one setup that works the same on Windows, Mac, and Linux, with the same SQL Server version as CI. Docker only runs the database, so you debug the API and front end normally.

## Contributing

Issues and suggestions are welcome. Since the project is opinionated, pull requests that change core stack choices may not be merged, but the discussion is always useful.

## License

[MIT](LICENSE). Use it for anything, including commercial projects.
