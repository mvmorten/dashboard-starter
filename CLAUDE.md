# CLAUDE.md

Instructions for Claude Code (and any AI assistant) working in this repo. The README explains the decisions and the reasons behind them; this file is the short list of rules to follow. When the two disagree, the README wins and this file should be fixed.

## What this project is

An opinionated, open-source dashboard starter: React + TypeScript, ASP.NET Core, SQL Server. It is built in public, one blog post per step, and every step must leave the repo in a state a stranger can clone and run.

**The guiding principle: no magic.** The audience is developers who want to understand the whole stack. A reader should be able to follow any feature from a React component, through the API, to the exact SQL it runs. When a framework feature does a lot of work out of sight, prefer the plainer option you can read. Several popular defaults were rejected on purpose for this reason; do not reintroduce them (see "Do not" below).

## Workflow

- Never commit to `main`. `main` is protected: pull request required, squash merge only, linear history.
- One branch per change, named by area or step: `step-2/solution-layout`, `docs/readme-fix`.
- Every PR description explains what changed and **why**. PR descriptions become squash commit messages and are source material for the blog posts.
- Keep a short **build log** in the PR description while working: decisions made, things that surprised you, anything that broke and how it was fixed. Mistakes are part of the story; include them.
- Anything still to do before merging is a `- [ ]` checkbox in the PR description, never a sentence. The PR description check (`pr-description.yml`) fails on an unchecked box, as it does on the word TODO. Boxes inside fenced code blocks and quotes don't count.
- Each blog post gets a release tag `v0.N` (post number). The maintainer creates tags and releases.
- If a change needs a decision that isn't covered here or in the README, stop and ask rather than picking a default.
- Testing anything other than Development? Run the API and the Db runner with `dotnet run --no-launch-profile`. The launch profiles set the environment to Development and silently override whatever you set; this has bitten the deploy and the app shell steps.

## Stack

- **Front end:** React + TypeScript, Vite. Chosen in the app shell step (step 4): plain CSS (no UI kit), React Router in declarative mode, TanStack Query for server data. The data grid (step 10) is hand-built, no library: `src/Web/src/grid/`, used by Customers, Members and the audit log; a new list uses it, and a sort or filter value reaches SQL only through a fixed allow-list (`CustomerStore.SortColumns`). Forms (step 11) are hand-built too, no form library: field components and `useForm` in `src/Web/src/forms/`. A field rule lives twice, in C# (`CustomerValidation.cs`, `PasswordRules.cs`) and in a pure TS module (`customers/rules.ts`, `auth/passwordRules.ts`) with the same messages word for word; change both and add a case to the shared JSON (`rule-cases.json`, `password-cases.json`), which `npm test` and `.github/scripts/rule-cases.mjs` (against the API) both run. Client checks are never the security boundary, and sign-in gets none. Unit tests use Node's own runner (`npm test`, `*.test.ts` next to the code, checked by `tsconfig.node.json`): keep tested logic in pure modules with no imports, like `customers/merge.ts`. When a file mixes logic with React or browser objects, move the logic into a pure module beside it and test that (`auth/can.ts` beside `permissions.ts`, `layout/menuIndex.ts` beside `menuKeyboard.ts`, `apiError.ts` beside `api.ts`).
- **End-to-end:** one Playwright smoke test, `src/Web/e2e/smoke.spec.ts` (`npm run test:e2e`), against the Vite dev server and the API in Development. One happy path, not a suite: a rule or an edge case gets a unit test or a check script instead (README, "Testing and CI"). Find things by role and label (`getByRole`, `getByLabel`), never by CSS class or test id; if a control has no accessible name, give it one.
- **API:** ASP.NET Core Web API with **controllers**, current .NET LTS.
- **Database:** SQL Server, one shared database for all tenants.
- **Data access:** Dapper, hand-written SQL inline in C#.
- **Schema:** idempotent SQL scripts in `/sql`, applied by `src/Db`.
- **Auth:** own user tables, Argon2id hashing, ASP.NET Core cookie authentication.
- **Email:** Resend's REST API with a plain `HttpClient`, behind `IEmailSender` (`src/Api/Email/`). Off without its settings; Development writes emails as files to `.dev-mail/`.
- **Local dev:** Docker Compose runs SQL Server only. API and front end run natively.
- **CI and deploy:** GitHub Actions. Hosting: Azure App Service + Azure SQL (see "Deployment").

## Code conventions

Enforced by `.editorconfig`, ESLint, and Prettier where possible.

- **2-space indentation everywhere** (C#, TS, SQL, JSON, YAML). Spaces, not tabs. Intentionally not the .NET default of 4.
- **Braces always.** Never a single-line `if`/`for`/`while` without braces, in C# or TypeScript.
- **Prefer early returns** (guard clauses) over nesting. Pull deep nesting into well-named methods.
- **Brace placement:** own line in C# (Allman), same line in TypeScript (Prettier default).
- **C#:**
  - Classic `Program` class with `static void Main` / `static async Task Main`. No top-level statements.
  - `<ImplicitUsings>disable</ImplicitUsings>`. Every file lists its own `using` lines.
  - File-scoped namespaces (`namespace DashboardStarter.Api.Users;`).
  - Nullable reference types enabled.
- **TypeScript / React:** standard Prettier formatting; ESLint with `curly: "all"`.
- **One-time notices after a navigation** ("Deleted: ...", "Customer added.") go through `useArrivalNotice` (`src/Web/src/layout`), which removes them from history state so a reload doesn't repeat them. Never read `location.state` for a notice directly.
- **Mobile first.** Write the base CSS for a phone, then add `min-width` media queries for larger screens (never the other way around).
  - Every screen works at 390 px wide with no sideways scrolling of the page. Check at 390 px and 1280 px before opening a PR, and say in the PR that you did.
  - Wide content (data grids, code, diagrams) scrolls inside its own container, never the page.
  - Touch targets at least 44 x 44 px. Form inputs at least 16 px font size, so iOS doesn't zoom in on focus.
  - Don't rely on hover: anything a hover reveals must also be reachable by tap and keyboard.

## Logging

- Built-in `Microsoft.Extensions.Logging` with the console provider. No logging library.
- Always inject `ILogger<T>` (constructor injection). Not `ILogger`, not `ILoggerFactory`, not `app.Logger`.
- Message templates with named placeholders, never interpolation: `_logger.LogInformation("Applied {Migration}", name)`, not `$"Applied {name}"`. CA2254 is an error, so the build enforces this.
- Never log secrets: passwords, connection strings, tokens, cookies, password hashes.
- Every request's log scope carries `TraceId` (the request id), `UserId` and `TenantId` (`RequestLogScopeMiddleware`). Ids only, never names or emails.
- Output is JSON outside Development and text in Development, chosen by `Logging:Console:FormatterName` in the two appsettings files. Anything that reads a non-Development log (CI, a script) parses lines with `jq`; don't grep for the text format.
- **Don't catch an exception just to log it or to answer 500.** Let it reach `UnhandledExceptionMiddleware` (`src/Api/Hosting`), which logs it once and answers with ProblemDetails and a `requestId`. Catch only what the code can do something about (`SqlException` in a health check, a job's own run). An error response never carries an exception's type, message or stack trace.
- Log an endpoint's name or a route template, never `Request.Path` or other text the caller chose.
- A request the client abandoned is logged as information by the same middleware. Pass the `CancellationToken` through to every query so it can end early.
- OpenTelemetry (`src/Api/Hosting/TelemetrySetup.cs`) is off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set, and the deploy doesn't set it. OTLP only: no vendor's exporter or SDK. Logs stay on the console, not OTLP. Never set the `OTEL_DOTNET_EXPERIMENTAL_*` variables that record query string values or SQL parameters, and never add a span attribute, tag or metric label holding something a user typed, a name, an email or a token. Ids and route templates only: a signed-in request's span gets `user.id` and `tenant.id` in `RequestLogScopeMiddleware`, beside the log scope. A new anonymous or noisy endpoint that shouldn't be traced goes in `IsWorthTracing`.
- Health: `/api/health` (status and build, for people and the deploy), `/api/health/live` (never touches the database; what a platform's restart probe gets) and `/api/health/ready` (database reachable). Don't add a dependency check to `live`.
- A new setting that a wrong value would break at run time gets a line in `SettingsCheck.Problems` (`src/Api/Hosting`), so the API refuses to start instead.
- The Db runner is a CLI: its per-file results go to `Console`. That's output, not logging.

## Dependencies

- Prefer what's built in: .NET and ASP.NET Core, browser APIs, React.
- A library must earn its place through **necessity** (no built-in way), **safety** (closes a security hole), or a **real gain in correctness** (Dapper: hand-written row mapping is error-prone code). Convenience alone isn't enough.
- Loosely held: a guide for the decision, not a ban on good libraries.
- Ask before adding any dependency (NuGet or npm, runtime or dev tooling). Justify it in the PR and add a row to the README's Dependencies table. Removing one also updates the table.

## Database conventions

- **Keys:** `int IDENTITY` on every table; `bigint` only for tables that grow without limit (audit log, events). No public GUID columns.
- **Tenant-owned tables** carry `TenantId`, lead their indexes with it, and are covered by the Row-Level Security policy.
- **Global tables** (no `TenantId`, no RLS): `Users`, `Tenants`, `TenantUsers`, `Roles`, `RolePermissions`. One user account can belong to many tenants; roles are per tenant (`TenantUsers.RoleId`, one per membership).
- **Standard columns** on tenant-owned tables: `TenantId`, `CreatedAt`, `CreatedBy`, `UpdatedAt`, `UpdatedBy` (`datetime2`, UTC), `DeletedAt`, `DeletedBy` (soft delete, NULL until deleted), `RowVersion rowversion`. Always write `rowversion`, never `timestamp`. Copy `Customers` (`0013_customers.sql`). The `*By` columns come from the signed-in user, never the request body.
- **Soft delete:** DELETE sets `DeletedAt` and `DeletedBy`. Every app query says `AND DeletedAt IS NULL` explicitly, updates included; no view that hides deleted rows. A deleted row is a 404 everywhere. The exceptions are queries that are about deleted rows, and are named for it: the Deleted list (`status=Deleted`), `GetDeletedAsync`, `RestoreAsync`, `ExistsIncludingDeletedAsync`, the audit log's customer join, and the demo row cap.
- **Audit log:** every write to an audited entity (Customers; Members' role, status and display name; the tenant's name) calls `AuditLog.WriteAsync` (`src/Db/Audit`) in the same transaction as the change, with `AuditChanges` built field by field (an allow-list: never a whole row, never a secret). A save that changes nothing writes nothing, `UpdatedAt` included. `UserId` and `TenantId` come from the session. No triggers, no temporal tables.
- **`AuditLog` is append-only:** the API never updates or deletes it, and `app_runtime` is denied both. Only `dbo.DeleteDemoTenantAuditLog` (sandbox cleanup, expired demo tenants) removes entries. Don't lift the DENY; don't add another path without asking.
- **A new audited write gets a case in `.github/scripts/audit-checks.sh`.**
- **Optimistic concurrency:** `rowVersion` (base64) goes in the request body, DELETE included. Updates include `AND RowVersion = @RowVersion AND DeletedAt IS NULL` and use `OUTPUT inserted.RowVersion`. Zero rows updated: 404 if the row is gone or deleted, otherwise 409 Conflict: ProblemDetails with `rowVersion` and `current` (the record as it is now) as extensions. 409 means only "someone else changed this"; use other codes for other refusals (the demo cap is 422).
  - **The exception: one name on a global row whose `RowVersion` moves for other reasons.** Your own display name (`PUT /api/profile`, sends `loadedDisplayName`) and the tenant's name (`PUT /api/settings/name`, sends `loadedName`). The update compares the stored name under `UPDLOCK` instead of `RowVersion`, because `Users.RowVersion` changes on every sign-in, failed sign-in and lockout, and a demo row's (Users and Tenants) whenever its sandbox is kept alive, which would make 409s nobody caused. The 409 carries `current` and no `rowVersion`. Use it only for a single field on such a row; everything else keeps `rowVersion`.
- **Row-Level Security:** the API sets `SESSION_CONTEXT(N'TenantId')` (read-only) on each connection; `Security.TenantAccessPolicy` filters every tenant-owned table and blocks writes into other tenants. No tenant set means no rows (fails closed). App queries still filter by `TenantId` explicitly; RLS is the safety net, not the primary filter, and doesn't hide soft-deleted rows.
- **The policy and its predicate are one script**, `sql/programmable/Security.fn_TenantAccessPredicate.sql` (drop policy, alter function, create policy). **A new tenant-owned table gets its filter, AFTER INSERT and AFTER UPDATE lines there**; CI (`rls-checks.sh`) fails otherwise. `TenantUsers` is the one global table with a `TenantId` and stays out.
- **No RLS exemption for any login**, the admin included. Work outside a request sets the tenant itself (`TenantSession` in `src/Db/Tenants`, `SqlConnectionFactory.OpenForTenantAsync`).
- **A data migration on a tenant-owned table starts with the line `-- for-each-tenant`**: the runner runs it once per tenant with that tenant in `SESSION_CONTEXT`, in one transaction. Without it, RLS shows the migration no rows and it silently changes nothing. Keep schema changes in a separate migration before it, and filter by `CAST(SESSION_CONTEXT(N'TenantId') AS int)`.
- **SQL in C#:** raw string literals (`"""`), **parameters only**. Never build SQL with `$` interpolation or concatenation of values. Dynamic pieces (sort column, direction) come only from a fixed allow-list in code.
- **Every index filtered to live rows includes `DeletedAt`** (`INCLUDE (DeletedAt)` on an index `WHERE DeletedAt IS NULL`). Without it SQL Server goes back to the table for every row, or scans the whole table (migrations 0021 and 0022 have the numbers). CI fails on one that leaves it out.
- **A paged list finds the page's ids first, then its rows** (`CustomerStore.ListAsync`): the inner query returns only ids, in an order an index has, with `OFFSET`; the outer one fetches those rows. `SELECT` the columns with `OFFSET` looks up every skipped row in the table. A new sort gets an index in its order (led by `TenantId`, filtered to live rows, `DeletedAt` and any filter column included).
- **Stored procedures** only where they clearly help (set-based batch work, heavy reporting, a permission boundary like `dbo.DeleteDemoTenantAuditLog`). Default is inline SQL.

### Profile

- `/profile` (`src/Web/src/pages/Profile.tsx`, `src/Api/Profile`): your display name (editable), email (read only: changing it needs a confirmation email, not built), your active tenants with your role in each (role names as data), and a Change password link (not for demo accounts). Needs only a signed-in user, no permission, with or without a tenant. No user id ever comes from the browser.
- A name change goes through `UserProfiles.RenameAsync` (`src/Db/Users`): one transaction that updates `Users` and writes one `Member` audit entry (`displayName`, old and new) in each tenant where the user's membership is active. It runs on `SqlConnectionFactory.OpenWithoutTenantAsync` and sets each tenant itself (not read-only), so RLS checks every insert; that is the only API code that changes the tenant on a connection, and its tenants come from `TenantUsers`. Don't use that connection for anything a request's tenant should limit.
- The name rule (trimmed, required, at most 200) is `src/Db/Names/NameRules.cs` and `src/Web/src/forms/nameRules.ts`, with cases in `forms/name-cases.json`. After a save the page invalidates every query, since the name is read fresh by the menu, Members, the audit log and customers.

### Settings

- `/settings` (`src/Web/src/pages/Settings.tsx`, `src/Api/Settings`): the current tenant's settings, with `tenant.manage` (Admin, migration 0024). Menu link only with `can("tenant.manage")`; every action has `[Authorize(Policy = Permissions.TenantManage)]`. Always the session's tenant: no tenant id from the browser.
- One section per setting, each standing alone: its own component on the page (own id prefix for `useForm`), its own block in `settings/settings.ts`, its own `GET` and `PUT` on `api/settings/{section}`, its own store method. A new setting copies the name's; a setting with another permission gets its own actions, never a conditional answer from a shared one.
- The tenant's name uses the shared name rule (`NameRules.cs`, `nameRules.ts`, `name-cases.json`, which `rule-cases.mjs` also runs against `PUT /api/settings/name`). A rename writes one `Tenant` audit entry (`EntityId` = the tenant's id, `name` old and new) on the request's connection, in the same transaction. After a save the page invalidates every query, so the switcher and the pages' leads update without a reload.
- Demo tenants can be renamed: cleanup finds them by `IsDemo`, never by name.

### Dashboard and background jobs

- The dashboard home reads from `src/Api/Dashboard`: one endpoint per permission (`customers`, `activity`, `jobs`), each with its own `[Authorize(Policy = ...)]`. A new section that needs another permission gets its own endpoint; never return a section conditionally from a shared one.
- The page is `src/Web/src/pages/Dashboard.tsx`, one hook per endpoint (`dashboard/useDashboard.ts`): each section loads and fails on its own, and a section is only asked for when `can()` allows it. The chart is hand-built SVG (`dashboard/BarChart.tsx`), no chart library; its arithmetic and its summary sentence are in the pure module `dashboard/chart.ts`. Every chart has a text summary and a table view, takes its colors from the tokens, and shows nothing on hover that tap and the arrow keys can't reach.
- Chart days are the viewer's calendar days: the zone comes in as `?timeZone=`, is checked by `DayBuckets.FindZone`, and reaches SQL only as UTC start and end times. No `AT TIME ZONE` on a column.
- **Every run of a background job is recorded** with `JobRuns.RecordAsync` (`src/Api/Jobs`): once on success, once in the `catch`, by the instance that held the lock; a skipped run records nothing. Each run is also one span from `TelemetrySetup.Jobs`, named for the job, with counts as tags and the exception's type (never its message) on failure; copy `SandboxCleanupService.RunOnceAsync`. A job must stop on its `stoppingToken` and leave nothing half done if it's killed instead (one transaction per unit of work, locks on the session): App Service's grace period after SIGTERM isn't guaranteed (README, "Stopping"). The summary is counts only (no ids, names or emails), and `Error` is the exception type and SQL error number, never a message. The API never returns `Error`.
- `BackgroundJobRuns` is global and stays that way: no `TenantId`, no foreign key to `Users` or `Tenants`. A job with per-tenant results gets a tenant-owned table instead.

### `/sql` folder

```
/sql
  /migrations     run once, in order; numbered 0001_name.sql; idempotent; never edited after they have run
  /programmable   CREATE OR ALTER; rerun every time; edit in place
  /seed           development only
```

- Every migration checks before it changes (`IF NOT EXISTS`, `IF COL_LENGTH(...) IS NULL`, `IF OBJECT_ID(...) IS NULL`).
- To change something a migration already did, write a new migration.
- Apply with `dotnet run --project src/Db -- migrate`; seed with `dotnet run --project src/Db -- seed`; create or update the API's login with `dotnet run --project src/Db -- app-user`.
- Accounts: `create-user` (`--role`, default Member), `set-password` (prompt or `--password-stdin`, never a password argument), and `set-role`. All three refuse demo accounts. `seed` makes the local account `admin@example.com` (`src/Db/Users/LocalAccount.cs`).

### Demo sandboxes

- "Try the demo" gives each visitor a private sandbox (`src/Api/Demo`): a demo user, a "Demo" tenant (Admin) and an "Other Demo" tenant (Read-only), sample members, sample customers in each tenant, and a little audit history in "Demo" (with one customer already deleted). Its contents are defined once, in `SandboxDefinition.cs`. There's no shared demo account.
- A demo tenant holds at most 200 customers (`Demo:MaxCustomersPerTenant`), deleted ones counted, checked under a lock on the tenant row. Only `IsDemo` tenants are capped.
- Demo rows have `IsDemo = 1` and an `ExpiresAt` (Users and Tenants); a CHECK allows `ExpiresAt` only on demo rows. Find demo rows by `IsDemo`, never by name or email (migration 0012 is the one exception, and says why).
- A demo account never gets a password. Inside its own tenants it's a normal account; don't add refusals just because a user is a demo user.
- Off by default (`Demo:SandboxesEnabled`). Off means: no button, `POST /api/demo/sandbox` is a 404, no cleanup service.
- Cleanup is `SandboxCleanupService` (a `BackgroundService` with `PeriodicTimer`) running `SandboxCleanup` under `sp_getapplock`. It works on each tenant's rows on a connection with that tenant in `SESSION_CONTEXT` (`SqlConnectionFactory.OpenForTenantAsync`). Never give it, or any login, an RLS exemption.
- **A new table with a `TenantId` column or a foreign key to `Users` or `Tenants` goes in `SandboxCleanup.TenantRows` or `UserRows`** (children first; `AuditLog` is first and goes through its procedure). With sandboxes on, the API refuses to start otherwise. A tenant-owned table also goes in the RLS policy (above).
- The runner journals migrations in `SchemaVersions` (file name, content hash, applied at), skips applied ones, and fails if an applied migration's hash changed.
- **The API never changes the schema.** At startup it only checks that no migrations are pending and refuses to start with a clear message naming the command to run.

## Deployment

- Azure App Service (Linux) runs the API and serves the React build from `wwwroot`; Azure SQL holds the data. Resources are defined in `infra/main.bicep`; the one-time setup is in `docs/deploy-azure.md`.
- `.github/workflows/deploy.yml` deploys `main` after CI passes: build, `migrate`, `app-user`, set app settings, zip deploy, health check. Order matters: migrate before deploying code. Only CI calls it; to redeploy, run CI by hand on `main`.
- One build stamp (CI run number, commit, UTC time) for the whole app: passed to `dotnet publish` as `-p:BuildNumber/BuildCommit/BuildTime` and to Vite as `VITE_BUILD_*`. The health check must see the deployed commit, not just "Healthy".
- The deploy runs `migrate` **before** the new code starts, so the old code briefly runs against the new schema. Migrations must only add (new tables, nullable or defaulted columns). Removing or renaming something takes two deploys: stop using it, then drop it.
- The API connects as its own login in the `app_runtime` role (data only, no DDL). Only the Db runner uses the admin login. Never give the API's login schema rights.
- Operational choices that depend on a fork's infrastructure, budget or people (backups, log retention, alerts, a WAF) are notes in the README's "Running in production", not code and not Bicep resources. Don't add a billed Azure resource to `infra/main.bicep` without asking.
- No Azure-specific code in the app, with one exception: Data Protection keys live in Azure Blob Storage, wrapped by a Key Vault key, reached with the app's managed identity (`Hosting/DataProtectionSetup.cs`). It only switches on when `DataProtection__BlobUri` and `DataProtection__KeyId` are set. Configuration comes from environment variables (`ConnectionStrings__Default`, `CanonicalHost`, `DataProtection__*`, `Demo__SandboxesEnabled`, `ASPNETCORE_FORWARDEDHEADERS_ENABLED`). The deploy sets `Demo__SandboxesEnabled` from the repo variable `DEMO_ENABLED`.
- Email: the deploy sets `Email__From` and `Email__ResendApiKey` (from the `demo` environment secret `RESEND_API_KEY`) only when the variable `EMAIL_ENABLED` is `true`, after checking the sender domain's DNS records. Resend isn't an Azure resource and isn't in the Bicep file.
- Secrets live in the GitHub `demo` environment and App Service settings, never in the repo or the Bicep file. Bicep must not set app settings: it would replace the whole set and wipe the connection string.

## Security rules

- Passwords: Argon2id behind an `IPasswordHasher` interface; parameters m=19456 KiB, t=2, p=1, configurable; PHC string format; rehash on sign-in when parameters are weaker than current config.
- Random values for anything security-related (tokens, salts, codes): `System.Security.Cryptography.RandomNumberGenerator` only. Store only a SHA-256 hash of tokens.
- Cookies: `HttpOnly`, `Secure`, `SameSite`; antiforgery tokens on state-changing requests (one global filter, `Auth/AntiforgeryFilter.cs`). Deployed cookie names start with `__Host-`; Development drops the prefix and `Secure` follows the request, because the Vite proxy is plain http (`Auth/AuthCookies.cs`).
- Every endpoint requires a signed-in user (fallback policy). Opt out only with an explicit `[AllowAnonymous]`.
- **The Content-Security-Policy allows this site's own files and nothing else** (`SecurityHeadersMiddleware.ContentSecurityPolicy`). No inline `<script>` or `<style>`, no `style` attribute written into markup, no script, font, image or request to another origin. Don't loosen it (`'unsafe-inline'`, a hash, a nonce, a new origin) without asking. It lives twice: change `src/Web/src/csp.ts` too, whose test and CI compare them. Dev-only needs go in `devOnly` there, never in the C# policy.
- Response headers that every response needs are set in `SecurityHeadersMiddleware`, in `OnStarting`. A header set on the way in is lost when the exception middleware clears the response.
- Limits: 64 KB request bodies (`RequestLimits:MaxBodyBytes`; an upload endpoint raises its own with `[RequestSizeLimit]`), and one per-user limit on all signed-in requests (the rate limiter's `GlobalLimiter`). A new anonymous endpoint that does real work (writes, sends email, hashes) gets its own per-address policy, like sign-in.
- **A new endpoint gets a row in `.github/scripts/endpoints.mjs`**: what it needs (a permission, signed-in or anonymous) and whose rows it works on. CI reads the controllers and fails without it. An endpoint that returns a tenant's rows also gets a check in `isolation-checks.mjs` (`lists`); a new permission also goes in the roles at the top of `permission-checks.mjs`, and in `src/Web/src/auth/can.ts`, whose test compares the names with `Permissions.cs`.
- **Authorization checks permissions, never role names.** Permissions are constants in `src/Db/Authorization/Permissions.cs` (area.action, one line each on what it allows); roles are sets of them, defined by migrations. Endpoints use `[Authorize(Policy = Permissions.X)]`; the front end uses `can(permission)` from `src/Web/src/auth/permissions.ts`, which only hides things. Role names appear only in role definitions (migrations, `SandboxDefinition`, `LocalAccount`) and test data.
- Permissions are loaded with the session check (cached for `Auth:SessionCheckSeconds`), never stored in the cookie. A change to someone's role or membership clears their `SessionCache` entry.
- Membership changes go through `src/Db/Users/Memberships.cs` (API and Db runner): it locks the tenant row and keeps the tenant's last active member with `members.manage`.
- Links in emails are built from `CanonicalHost` (Development: the Vite dev server), never from the request's `Host` header. Reset tokens go in the URL fragment (`#token=`), never the query string, and never in a log, in Development too.
- Password rules live in one place, `src/Db/Passwords/PasswordRules.cs` (12 to 128 characters, not the email, no composition rules), used by the API and the Db runner.
- Sign-in failures all get one generic message, and unknown emails still run a hash, so nothing reveals which accounts exist.
- Before opening a PR that touches authentication, authorization, tenant filtering or RLS, cookies, tokens, SQL, file handling, or the workflows, run `/security-review` and put a one-line summary of its result in the PR description (findings fixed, or why they don't apply).
- CodeQL runs on every PR from `.github/workflows/codeql.yml` (advanced setup). Keep CodeQL "default setup" off in the repo settings: GitHub rejects the workflow's results while it is on. Fix its findings rather than dismissing them; if one is a false positive, say why in the PR.
- Security reports go through GitHub private vulnerability reporting (`SECURITY.md`). Never discuss an unfixed vulnerability in a public issue, PR, or commit message.

## Do not

- Add Entity Framework Core, ASP.NET Core Identity, JWT bearer auth for the browser, minimal API endpoints, or top-level statements.
- Turn on implicit usings.
- Run migrations from the API, from a hosted service, or on startup in any environment.
- Use `System.Random` or `Guid.NewGuid()` for tokens or secrets.
- Interpolate values into SQL strings.
- Add a front-end library, a NuGet package, or dev tooling without asking first (see "Dependencies").
- Interpolate values into log messages, or log secrets.
- Commit secrets. Local dev credentials live in `.env` (gitignored) with a committed `.env.example`.

## Writing style for docs, PRs, and comments

- Plain, direct English. Explain the "why", not just the "what".
- Don't use em dashes.
