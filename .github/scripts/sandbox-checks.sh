#!/usr/bin/env bash
# Demo sandbox checks against a running API, with curl, jq and sqlcmd. CI runs this
# (.github/workflows/ci.yml) against its own API instance. You can run it locally too, after
# migrate and seed, from the repo root (Git Bash on Windows: export MSYS_NO_PATHCONV=1, and a
# TMPDIR written C:/like/this, so docker and curl both understand the paths):
#
#   SQLCMD="docker compose exec -T sqlserver /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P LocalDevOnly!ChangeMe1 -C -b -I -h -1 -W -d DashboardStarter" \
#     BASE=http://localhost:5085 bash .github/scripts/sandbox-checks.sh
#
# Expects the API in Development (sandboxes on) started with Auth__SessionCheckSeconds=2,
# Demo__CleanupInterval=00:00:02 and Demo__SandboxPermitLimit raised, and $SQLCMD running
# queries as the admin login (the checks look at rows the API never shows). -I turns on
# QUOTED_IDENTIFIER, which updates to tables with filtered indexes need; SqlClient has it on.
#
# Role names appear here as test data. The code under test only ever checks permissions.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

json() { jq -r "$@" "$body"; }
sql() { $SQLCMD -Q "SET NOCOUNT ON; $1"; }
tenant_id() { json --arg name "$1" '.tenants[] | select(.name == $name) | .id'; }
load_members() {
  expect "$(status "$1" "$BASE/api/members")" 200
  cp "$body" "$work/members.json"
}
member() { jq -r --arg name "$1" ".members[] | select(.displayName == \$name) | $2" "$work/members.json"; }
role_id() { jq -r --arg name "$1" '.roles[] | select(.name == $name) | .id' "$work/members.json"; }
set_role() {
  load_members "$1"
  put "$1" "/api/members/$(member "$2" .userId)/role" \
    "{\"roleId\":$(role_id "$3"),\"rowVersion\":\"$(member "$2" .rowVersion)\"}"
}
set_status() {
  load_members "$1"
  put "$1" "/api/members/$(member "$2" .userId)/status" \
    "{\"status\":\"$3\",\"rowVersion\":\"$(member "$2" .rowVersion)\"}"
}
# customers_in <tenant ids, comma-separated>: how many Customers rows those tenants have, deleted
# ones included. Row-Level Security applies to the admin too, so each tenant is counted in its own
# context.
customers_in() {
  local total=0 id
  for id in ${1//,/ }; do
    total=$((total + $(sql "EXEC sp_set_session_context @key = N'TenantId', @value = $id; SELECT COUNT(*) FROM dbo.Customers;")))
  done
  echo "$total"
}
# audit_in <tenant ids, comma-separated>: how many audit entries those tenants have, counted the
# same way.
audit_in() {
  local total=0 id
  for id in ${1//,/ }; do
    total=$((total + $(sql "EXEC sp_set_session_context @key = N'TenantId', @value = $id; SELECT COUNT(*) FROM dbo.AuditLog;")))
  done
  echo "$total"
}
real_tenants() { sql "SELECT STRING_AGG(Id, ',') FROM dbo.Tenants WHERE IsDemo = 0;"; }
# The sandbox suffix in an address: visitor-1a2b3c4d5e6f@demo.invalid -> 1a2b3c4d5e6f
suffix_of() { echo "$1" | sed -n 's/^visitor-\([0-9a-f]*\)@demo\.invalid$/\1/p'; }
# Everything that isn't a demo row, to show cleanup never touches it.
real_rows() {
  sql "SELECT
    (SELECT COUNT(*) FROM dbo.Users WHERE IsDemo = 0),
    (SELECT COUNT(*) FROM dbo.Tenants WHERE IsDemo = 0),
    (SELECT COUNT(*) FROM dbo.TenantUsers AS tu JOIN dbo.Tenants AS t ON t.Id = tu.TenantId WHERE t.IsDemo = 0),
    (SELECT COUNT(*) FROM dbo.PasswordResetTokens AS p JOIN dbo.Users AS u ON u.Id = p.UserId WHERE u.IsDemo = 0),
    (SELECT CHECKSUM_AGG(CHECKSUM(Id, RoleId, Status)) FROM dbo.TenantUsers AS tu WHERE EXISTS (SELECT 1 FROM dbo.Tenants AS t WHERE t.Id = tu.TenantId AND t.IsDemo = 0));" | tr '\n' ' '
  echo "$(customers_in "$(real_tenants)") $(audit_in "$(real_tenants)")"
}
# rows_for <suffix> <tenant ids> -> the users, tenants, memberships, customers and audit entries
# of one sandbox, still in the database
rows_for() {
  echo "$(sql "SELECT
    (SELECT COUNT(*) FROM dbo.Users WHERE Email LIKE '%-$1@demo.invalid'),
    (SELECT COUNT(*) FROM dbo.Tenants WHERE Id IN ($2)),
    (SELECT COUNT(*) FROM dbo.TenantUsers WHERE TenantId IN ($2));") $(customers_in "$2") $(audit_in "$2")"
}
wait_until_removed() {
  for attempt in $(seq 1 30); do
    if [ "$(rows_for "$1" "$2")" = "0 0 0 0 0" ]; then return 0; fi
    sleep 0.5
  done
  echo "Sandbox $1 is still there: $(rows_for "$1" "$2") (users tenants memberships customers audit entries)."
  exit 1
}

echo "1. Try the demo: a private user, two tenants, the sample members and customers, and a signed-in session"
expect "$(start_demo "$work/a")" 204
expect "$(status "$work/a" "$BASE/api/auth/me")" 200
a_email=$(json .user.email)
a=$(suffix_of "$a_email")
[ -n "$a" ] || { echo "Unexpected sandbox address: $a_email"; exit 1; }
expect "$(json .user.isDemo)" true
expect "$(json '[.tenants[].name] | join(",")')" "Demo,Other Demo"
a_demo=$(tenant_id Demo)
a_other=$(tenant_id "Other Demo")
expect "$(json .currentTenantId)" "$a_demo"
expect "$(json .role)" Admin
expect "$(json '.permissions | join(",")')" "audit.view,customers.edit,customers.view,members.manage,members.view,tenant.manage"
# Exactly these rows, all IsDemo, none with a password, all expiring together.
sql "SELECT u.Email, u.IsDemo, CASE WHEN u.PasswordHash IS NULL THEN 'none' ELSE 'set' END, t.Name, t.IsDemo, r.Name, tu.Status
  FROM dbo.TenantUsers AS tu
  JOIN dbo.Users AS u ON u.Id = tu.UserId
  JOIN dbo.Tenants AS t ON t.Id = tu.TenantId
  JOIN dbo.Roles AS r ON r.Id = tu.RoleId
  WHERE tu.TenantId IN ($a_demo, $a_other)
  ORDER BY t.Name, u.Email;" | sed "s/$a/SUFFIX/" > "$work/sandbox.txt"
cat "$work/sandbox.txt"
cat > "$work/expected.txt" <<'EOF'
jordan.blake-SUFFIX@demo.invalid 1 none Demo 1 Member Disabled
lee.chen-SUFFIX@demo.invalid 1 none Demo 1 Read-only Active
priya.shah-SUFFIX@demo.invalid 1 none Demo 1 Member Active
sam.rivera-SUFFIX@demo.invalid 1 none Demo 1 Admin Active
visitor-SUFFIX@demo.invalid 1 none Demo 1 Admin Active
priya.shah-SUFFIX@demo.invalid 1 none Other Demo 1 Member Active
sam.rivera-SUFFIX@demo.invalid 1 none Other Demo 1 Admin Active
visitor-SUFFIX@demo.invalid 1 none Other Demo 1 Read-only Active
EOF
diff "$work/expected.txt" "$work/sandbox.txt"
expect "$(sql "SELECT COUNT(DISTINCT ExpiresAt) FROM (SELECT ExpiresAt FROM dbo.Users WHERE Email LIKE '%-$a@demo.invalid' UNION ALL SELECT ExpiresAt FROM dbo.Tenants WHERE Id IN ($a_demo, $a_other)) AS e;")" 1
# The visitor has just signed in; the sample members never have. Members shows the same.
expect "$(sql "SELECT STRING_AGG(Email, ',') WITHIN GROUP (ORDER BY Email) FROM dbo.Users
  WHERE Email LIKE '%-$a@demo.invalid' AND LastSignInAt > DATEADD(minute, -5, SYSUTCDATETIME());")" "$a_email"
expect "$(sql "SELECT COUNT(*) FROM dbo.Users WHERE Email LIKE '%-$a@demo.invalid' AND LastSignInAt IS NULL;")" 4
load_members "$work/a"
expect "$(jq -r '[.members[] | select(.lastSignInAt != null) | .email] | join(",")' "$work/members.json")" "$a_email"
# Sample customers (SandboxDefinition.Customers): more than a page in each tenant, different in
# each, made by the visitor. Demo has one more row, already deleted (below).
expect "$(customers_in "$a_demo"),$(customers_in "$a_other")" "31,27"
expect "$(status "$work/a" "$BASE/api/customers")" 200
expect "$(json .total),$(json '.items | length'),$(json '.items[0].name')" "30,25,100% Natural Soap Co."
a_customer=$(json '.items[1].id')
expect "$(sql "EXEC sp_set_session_context @key = N'TenantId', @value = $a_demo;
  SELECT COUNT(*) FROM dbo.Customers AS c JOIN dbo.Users AS u ON u.Id = c.CreatedBy WHERE u.Email = '$a_email';")" 30
# A little history (SandboxDefinition.History), in Demo only: six entries by the sample members,
# oldest first, each before now, and the customers they're about agree with them.
expect "$(audit_in "$a_demo"),$(audit_in "$a_other")" "6,0"
expect "$(sql "EXEC sp_set_session_context @key = N'TenantId', @value = $a_demo;
  SELECT STRING_AGG(CONCAT(u.DisplayName, ' ', a.Action, ' ', a.EntityType), ', ') WITHIN GROUP (ORDER BY a.Id)
  FROM dbo.AuditLog AS a JOIN dbo.Users AS u ON u.Id = a.UserId
  WHERE a.OccurredAt < SYSUTCDATETIME();")" \
  "Priya Shah Created Customer, Sam Rivera Deleted Customer, Sam Rivera Updated Customer, Priya Shah Updated Customer, Priya Shah Updated Customer, Sam Rivera Updated Member"
expect "$(sql "EXEC sp_set_session_context @key = N'TenantId', @value = $a_demo;
  SELECT COUNT(*) FROM dbo.AuditLog AS a
  JOIN dbo.Customers AS c ON c.Id = a.EntityId AND a.EntityType = 'Customer'
  WHERE (a.Action = 'Updated' AND c.UpdatedAt = a.OccurredAt AND c.UpdatedBy = a.UserId)
    OR (a.Action = 'Deleted' AND c.DeletedAt = a.OccurredAt AND c.DeletedBy = a.UserId)
    OR (a.Action = 'Created' AND c.CreatedAt = a.OccurredAt AND c.CreatedBy = a.UserId);")" 5
expect "$(status "$work/a" "$BASE/api/audit")" 200
expect "$(json .total),$(json '.items[0].entityName'),$(json '.items[0].userName')" "6,Jordan Blake,Sam Rivera"
expect "$(status "$work/a" "$BASE/api/customers?status=Deleted")" 200
expect "$(json .total),$(json '.items[0].name')" "1,Harbor Light Books (duplicate)"

echo "2. A second click is a second sandbox, and neither can see the other"
expect "$(start_demo "$work/b")" 204
expect "$(status "$work/b" "$BASE/api/auth/me")" 200
b=$(suffix_of "$(json .user.email)")
b_demo=$(tenant_id Demo)
b_other=$(tenant_id "Other Demo")
if [ "$a" = "$b" ] || [ "$a_demo" = "$b_demo" ]; then echo "The second click reused the first sandbox."; exit 1; fi
expect "$(post "$work/b" /api/auth/switch-tenant "{\"tenantId\":$a_demo}")" 403
expect "$(post "$work/a" /api/auth/switch-tenant "{\"tenantId\":$b_other}")" 403
load_members "$work/a"
if grep -q "$b" "$work/members.json"; then echo "Sandbox A sees sandbox B's members."; exit 1; fi
expect "$(jq '.members | length' "$work/members.json")" 5
expect "$(status "$work/b" "$BASE/api/customers/$a_customer")" 404

echo "3. In Demo the visitor is an Admin for real: member changes work"
expect "$(set_role "$work/a" "Priya Shah" Read-only)" 200
expect "$(set_status "$work/a" "Jordan Blake" Active)" 200
load_members "$work/a"
expect "$(member "Priya Shah" .roleName)" Read-only
expect "$(member "Jordan Blake" .status)" Active
echo "   Customers too: a change, and a soft delete (cleanup must remove deleted rows as well)"
expect "$(status "$work/a" "$BASE/api/customers/$a_customer")" 200
a_customer_name=$(json .name)
expect "$(put "$work/a" "/api/customers/$a_customer" "{\"name\":\"Changed in A\",\"status\":\"Active\",\"rowVersion\":\"$(json .rowVersion)\"}")" 200
antiforgery "$work/a"
expect "$(status "$work/a" -X DELETE -H "X-XSRF-TOKEN: $(xsrf "$work/a")" -H 'Content-Type: application/json' \
  -d "{\"rowVersion\":\"$(json .rowVersion)\"}" "$BASE/api/customers/$a_customer")" 204
echo "   Each of those four changes is in the audit log (cleanup must remove these too)"
expect "$(audit_in "$a_demo")" 10
echo "   Still not their own role, like anyone else"
expect "$(set_role "$work/a" "Demo Guest" Member)" 400
echo "   Sandbox B is unchanged"
load_members "$work/b"
expect "$(member "Priya Shah" .roleName)" Member
expect "$(member "Jordan Blake" .status)" Disabled
expect "$(status "$work/b" -G --data-urlencode "search=$a_customer_name" "$BASE/api/customers")" 200
expect "$(json .total)" 1
echo "   And the tenant's name (tenant.manage): renamed, with its audit entry. Cleanup finds"
echo "   sandboxes by IsDemo, never by name, so section 6 removes this one all the same"
expect "$(put "$work/a" /api/settings/name '{"name":"Demo, renamed","loadedName":"Demo"}')" 200
expect "$(json .name)" "Demo, renamed"
expect "$(audit_in "$a_demo")" 11
expect "$(sql "SELECT Name FROM dbo.Tenants WHERE Id = $b_demo;")" Demo

echo "4. In Other Demo the visitor is Read-only: no member, customer or tenant changes"
expect "$(post "$work/a" /api/auth/switch-tenant "{\"tenantId\":$a_other}")" 200
expect "$(json .role)" Read-only
expect "$(json '.permissions | join(",")')" "customers.view,members.view"
expect "$(set_role "$work/a" "Priya Shah" Read-only)" 403
expect "$(json .title)" "You don't have access to this"
expect "$(status "$work/a" "$BASE/api/customers")" 200
expect "$(json .total),$(json '.items[0].name')" "27,Ada Okafor"
expect "$(post "$work/a" /api/customers '{"name":"Not allowed","status":"Active"}')" 403
expect "$(status "$work/a" "$BASE/api/settings/name")" 403
expect "$(put "$work/a" /api/settings/name '{"name":"Not allowed","loadedName":"Other Demo"}')" 403
expect "$(sql "SELECT Name FROM dbo.Tenants WHERE Id = $a_other;")" "Other Demo"

echo "5. The Db runner won't give a demo account a password or a role"
if echo 'a-long-enough-password' | $DB set-password --email "$a_email" --password-stdin 2> "$work/refused.txt"; then
  echo "set-password gave a demo account a password."
  exit 1
fi
grep -q 'is a demo account' "$work/refused.txt"
if $DB set-role --email "$a_email" --tenant "$a_demo" --role Member 2> "$work/refused.txt"; then
  echo "set-role changed a demo account's role."
  exit 1
fi
grep -q 'is a demo account' "$work/refused.txt"

echo "6. An expired sandbox's session ends, and cleanup removes every row it owned (customers and audit"
echo "   entries too, with Row-Level Security on and the log append-only) and nothing else"
before=$(real_rows)
sql "UPDATE dbo.Users SET ExpiresAt = DATEADD(minute, -1, SYSUTCDATETIME()) WHERE Email LIKE '%-$a@demo.invalid';
  UPDATE dbo.Tenants SET ExpiresAt = DATEADD(minute, -1, SYSUTCDATETIME()) WHERE Id IN ($a_demo, $a_other);"
sleep 3
expect "$(status "$work/a" "$BASE/api/auth/me")" 401
wait_until_removed "$a" "$a_demo, $a_other"
expect "$(real_rows)" "$before"
echo "   Sandbox B is still there"
expect "$(rows_for "$b" "$b_demo, $b_other")" "5 2 8 58 6"
expect "$(status "$work/b" "$BASE/api/auth/me")" 200

echo "7. Using a sandbox keeps it alive; signing out ends it"
sql "UPDATE dbo.Users SET ExpiresAt = DATEADD(minute, 5, SYSUTCDATETIME()) WHERE Email LIKE '%-$b@demo.invalid';
  UPDATE dbo.Tenants SET ExpiresAt = DATEADD(minute, 5, SYSUTCDATETIME()) WHERE Id IN ($b_demo, $b_other);"
sleep 3
expect "$(status "$work/b" "$BASE/api/auth/me")" 200
# Moved to SandboxIdleMinutes (120) from now: well past the 5 minutes set above.
expect "$(sql "SELECT COUNT(*) FROM dbo.Tenants WHERE Id IN ($b_demo, $b_other) AND ExpiresAt > DATEADD(minute, 60, SYSUTCDATETIME());")" 2
expect "$(post "$work/b" /api/auth/sign-out)" 204
wait_until_removed "$b" "$b_demo, $b_other"

echo "8. While another instance holds the cleanup lock, this one removes nothing"
expect "$(start_demo "$work/c")" 204
expect "$(status "$work/c" "$BASE/api/auth/me")" 200
c=$(suffix_of "$(json .user.email)")
c_demo=$(tenant_id Demo)
c_other=$(tenant_id "Other Demo")
# A session that takes the same app lock and keeps it for 8 seconds, like a second instance
# halfway through a long run.
$SQLCMD -Q "DECLARE @r int; EXEC @r = sp_getapplock @Resource = N'DemoSandboxCleanup', @LockMode = 'Exclusive', @LockOwner = 'Session'; WAITFOR DELAY '00:00:08';" &
holder=$!
sleep 1
expect "$(post "$work/c" /api/auth/sign-out)" 204
sleep 5
expect "$(rows_for "$c" "$c_demo, $c_other")" "5 2 8 58 6"
wait "$holder"
wait_until_removed "$c" "$c_demo, $c_other"

echo "All sandbox checks passed."
