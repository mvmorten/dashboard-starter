#!/usr/bin/env bash
# Dashboard home checks against a running API, with curl, jq and sqlcmd: each count and the
# chart's series for a known tenant (a new demo sandbox), deleted customers left out, days in the
# viewer's time zone, each role getting exactly its sections, tenants kept apart, and the
# background job's runs (one row per run with the right summary, none for a skipped run,
# Succeeded = 0 for a failed one, pruned to the newest 100).
# CI runs this (.github/workflows/ci.yml) against its own API instance. Locally, after migrate,
# seed and the users below, from the repo root (Git Bash on Windows: export MSYS_NO_PATHCONV=1,
# and a TMPDIR written C:/like/this; its date command doesn't know time zones, so check 2 only
# passes on Linux and macOS):
#
#   SQLCMD="docker compose exec -T sqlserver /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P LocalDevOnly!ChangeMe1 -C -b -I -h -1 -W -d DashboardStarter" \
#     BASE=http://localhost:5094 bash .github/scripts/dashboard-checks.sh
#
# Expects the API in Development (sandboxes on) started with Auth__SessionCheckSeconds=2,
# Demo__CleanupInterval=00:00:02 and Demo__SandboxPermitLimit raised, and no other instance of
# the API running against the same database (it would record job runs too). Also the same users
# as customer-checks.sh (the "Create the customer check users" step in ci.yml), all with the
# password a-long-enough-password:
#   cadmin@example.com  Admin in Acme Corporation
#   cmem@example.com    Member in Acme Corporation and in Globex Industries
#   cro@example.com     Read-only in Acme Corporation
# $SQLCMD runs as the admin. Row-Level Security applies to it too, so queries set the tenant first.
#
# Role names appear here as test data. The code under test only ever checks permissions.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

PW=a-long-enough-password
JOB=DemoSandboxCleanup

json() { jq -r "$@" "$body"; }
sql() { $SQLCMD -Q "SET NOCOUNT ON; $1"; }
in_tenant() { sql "EXEC sp_set_session_context @key = N'TenantId', @value = $1; $2"; }
tenant_id() { json --arg name "$1" '.tenants[] | select(.name == $name) | .id'; }
# dash <jar> <section>[?query] -> the HTTP status of GET /api/dashboard/<section>
dash() { status "$1" "$BASE/api/dashboard/$2"; }
# The customers section's numbers as "total,added in 30 days,number of days".
numbers() { json '[.total, .addedLast30Days, (.days | length)] | join(",")'; }
# The chart as one digit per day, oldest first (no day here has more than 9).
series() { json '[.days[].added] | join("")'; }
# added_on <yyyy-mm-dd> -> how many were added that day, or nothing if the day isn't in the chart
added_on() { json --arg day "$1" '.days[] | select(.date == $day) | .added'; }
remove() {
  antiforgery "$1"
  status "$1" -X DELETE -H "X-XSRF-TOKEN: $(xsrf "$1")" -H 'Content-Type: application/json' \
    -d "{\"rowVersion\":\"$3\"}" "$BASE/api/customers/$2"
}
runs() { sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB';"; }
# The newest run's id. "Was another run recorded?" asks this, not the count: the count stops
# at 100, where each new run pushes the oldest out.
newest_run() { sql "SELECT ISNULL(MAX(Id), 0) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB';"; }
# wait_for_sql <query> <expected>: until the query gives that answer, for up to 30 seconds.
wait_for_sql() {
  for attempt in $(seq 1 60); do
    if [ "$(sql "$1")" = "$2" ]; then return 0; fi
    sleep 0.5
  done
  echo "Still not $2: $1 -> $(sql "$1")"
  exit 1
}

echo "1. A new sandbox's Demo tenant: the counts and the chart are the sample data's (SandboxDefinition)"
expect "$(start_demo "$work/a")" 204
expect "$(status "$work/a" "$BASE/api/auth/me")" 200
a_demo=$(tenant_id Demo)
a_other=$(tenant_id "Other Demo")
expect "$(dash "$work/a" 'customers?timeZone=UTC')" 200
# 30 live customers, 11 of them added in the last 30 days, on these days: the sample customers
# with CreatedDaysAgo 27, 21, 16 (two), 13, 9, 8, 5, 2 (two) and 1.
expect "$(numbers)" "30,11,30"
expect "$(series)" "001000001000020010001100100210"
expect "$(json .timeZone)" UTC
today=$(date -u +%F)
yesterday=$(date -u -d '1 day ago' +%F)
expect "$(json '.days[29].date')" "$today"
expect "$(json '.days[0].date')" "$(date -u -d '29 days ago' +%F)"
echo "   The deleted sample customer was added in those 30 days too, and isn't counted"
expect "$(in_tenant "$a_demo" "SELECT CONCAT(COUNT(*), ',', SUM(CASE WHEN DeletedAt IS NOT NULL THEN 1 ELSE 0 END))
  FROM dbo.Customers WHERE CreatedAt > DATEADD(day, -29, SYSUTCDATETIME());")" "12,1"
echo "   No time zone is UTC"
expect "$(dash "$work/a" customers)" 200
expect "$(json .timeZone),$(series)" "UTC,001000001000020010001100100210"

echo "2. Days are the viewer's: the same customers land on that zone's calendar days"
# The far ends of the map are a day or two apart, always: UTC+14 and UTC-12.
expect "$(dash "$work/a" 'customers?timeZone=Pacific/Kiritimati')" 200
expect "$(json '.days[29].date'),$(json .timeZone)" "$(TZ=Pacific/Kiritimati date +%F),Pacific/Kiritimati"
expect "$(dash "$work/a" 'customers?timeZone=Etc/GMT%2B12')" 200
expect "$(json '.days[29].date')" "$(TZ=Etc/GMT+12 date +%F)"
# A customer added at 00:30 UTC today: today in UTC, and still yesterday evening in Denver.
expect "$(dash "$work/a" 'customers?timeZone=America/Denver')" 200
denver_before=$(added_on "$yesterday")
in_tenant "$a_demo" "INSERT INTO dbo.Customers (TenantId, Name, CreatedAt) VALUES ($a_demo, N'Half past midnight UTC', DATEADD(minute, 30, CAST(CAST(SYSUTCDATETIME() AS date) AS datetime2)));"
expect "$(dash "$work/a" 'customers?timeZone=UTC')" 200
expect "$(numbers),$(added_on "$today"),$(added_on "$yesterday")" "31,12,30,1,1"
expect "$(dash "$work/a" 'customers?timeZone=America/Denver')" 200
expect "$(json .total),$(added_on "$yesterday")" "31,$((denver_before + 1))"
in_tenant "$a_demo" "DELETE FROM dbo.Customers WHERE Name = N'Half past midnight UTC';"
echo "   A zone that doesn't exist, or isn't a zone name at all, is a 400 that names the field"
for zone in Mars/Phobos ../../etc/passwd 'Mountain%20Standard%20Time' "$(printf 'a%.0s' $(seq 1 80))"; do
  expect "$(dash "$work/a" "customers?timeZone=$zone")" 400
  expect "$(json '.errors | keys | join(",")')" timeZone
done

echo "3. Activity: changes in the last 7 days, when the log starts, and the newest entries"
expect "$(dash "$work/a" activity)" 200
# Four of the six sample entries are inside 7 days; the other two are older, so the log starts
# before the window does.
expect "$(json '[.changesLast7Days, (.recent | length), .recent[0].entityName, .recent[0].userName, .recent[5].action] | join(",")')" \
  "4,6,Jordan Blake,Sam Rivera,Created"
expect "$(json '.firstEntryAt < .since')" true
echo "   The same entries, in the same shape, as the audit page's first ones"
jq -c '.recent' "$body" > "$work/recent.json"
expect "$(status "$work/a" "$BASE/api/audit")" 200
expect "$(jq -c '.items' "$body")" "$(cat "$work/recent.json")"

echo "4. Adding a customer moves the numbers; deleting it moves them back, and both are changes"
expect "$(post "$work/a" /api/customers '{"name":"Added today","status":"Active"}')" 201
id=$(json .id)
version=$(json .rowVersion)
expect "$(dash "$work/a" 'customers?timeZone=UTC')" 200
expect "$(numbers),$(added_on "$today")" "31,12,30,1"
expect "$(remove "$work/a" "$id" "$version")" 204
expect "$(dash "$work/a" 'customers?timeZone=UTC')" 200
expect "$(numbers),$(added_on "$today")" "30,11,30,0"
expect "$(dash "$work/a" activity)" 200
expect "$(json '[.changesLast7Days, (.recent | length), .recent[0].action, .recent[1].action] | join(",")')" "6,8,Deleted,Created"

echo "5. Read-only (Other Demo): the customer numbers, and no activity"
expect "$(post "$work/a" /api/auth/switch-tenant "{\"tenantId\":$a_other}")" 200
expect "$(json '.permissions | join(",")')" "customers.view,members.view"
expect "$(dash "$work/a" 'customers?timeZone=UTC')" 200
# 27 customers, 9 added in the last 30 days: CreatedDaysAgo 28, 23, 19, 14, 11, 7 (two), 4 and 3.
expect "$(numbers)" "27,9,30"
expect "$(series)" "010000100010000100100020011000"
expect "$(dash "$work/a" activity)" 403
expect "$(json .title)" "You don't have access to this"
expect "$(dash "$work/a" jobs)" 200
expect "$(post "$work/a" /api/auth/switch-tenant "{\"tenantId\":$a_demo}")" 200

echo "6. Tenants are separate: one sandbox's changes aren't in another's numbers, or in Acme's"
expect "$(sign_in "$work/admin" cadmin@example.com "$PW")" 200
acme=$(tenant_id "Acme Corporation")
expect "$(dash "$work/admin" 'customers?timeZone=UTC')" 200
acme_numbers=$(numbers)
expect "$(dash "$work/admin" activity)" 200
acme_changes=$(json .changesLast7Days)
expect "$(post "$work/a" /api/customers '{"name":"Only in sandbox A","status":"Active"}')" 201
expect "$(start_demo "$work/b")" 204
expect "$(dash "$work/b" 'customers?timeZone=UTC')" 200
expect "$(numbers)" "30,11,30"
expect "$(dash "$work/b" activity)" 200
expect "$(json .changesLast7Days),$(json '[.recent[].entityName] | index("Only in sandbox A")')" "4,null"
expect "$(dash "$work/admin" 'customers?timeZone=UTC')" 200
expect "$(numbers)" "$acme_numbers"
expect "$(dash "$work/admin" activity)" 200
expect "$(json .changesLast7Days)" "$acme_changes"
echo "   Acme's numbers are Acme's rows: live customers only, and its own log"
expect "$(dash "$work/admin" 'customers?timeZone=UTC')" 200
expect "$(json .total),$(json .addedLast30Days)" \
  "$(in_tenant "$acme" "SELECT CONCAT(COUNT(*), ',', ISNULL(SUM(CASE WHEN CreatedAt >= DATEADD(day, -29, CAST(CAST(SYSUTCDATETIME() AS date) AS datetime2)) THEN 1 ELSE 0 END), 0)) FROM dbo.Customers WHERE DeletedAt IS NULL;")"
[ "$(in_tenant "$acme" "SELECT COUNT(*) FROM dbo.Customers WHERE DeletedAt IS NOT NULL;")" -gt 0 ]
expect "$(dash "$work/admin" activity)" 200
expect "$(json .changesLast7Days)" "$(in_tenant "$acme" "SELECT COUNT(*) FROM dbo.AuditLog WHERE OccurredAt >= DATEADD(day, -7, SYSUTCDATETIME());")"

echo "7. Each role gets its sections from the API, and nobody gets any signed out"
expect "$(sign_in "$work/mem" cmem@example.com "$PW")" 200
expect "$(post "$work/mem" /api/auth/switch-tenant "{\"tenantId\":$acme}")" 200
expect "$(sign_in "$work/ro" cro@example.com "$PW")" 200
for jar in mem ro; do
  expect "$(dash "$work/$jar" customers)" 200
  expect "$(dash "$work/$jar" activity)" 403
  expect "$(dash "$work/$jar" jobs)" 200
done
for section in customers activity jobs; do
  expect "$(dash "$work/admin" "$section")" 200
  expect "$(dash "$work/nobody" "$section")" 401
done

echo "8. The job's last run, for any signed-in user: counts only"
expect "$(dash "$work/ro" jobs)" 200
expect "$(json '[(.jobs | length), .jobs[0].name, .jobs[0].intervalSeconds, .jobs[0].lastRun.succeeded] | join(",")')" "1,$JOB,2,true"
expect "$(json '.jobs[0].lastRun | keys | join(",")')" "finishedAt,removed,startedAt,succeeded"
expect "$(json '.jobs[0].lastRun.removed | keys | join(",")')" "rows,tenants,users"
expect "$(json '.jobs[0].nextRunDue > .jobs[0].lastRun.startedAt')" true
echo "   One row per run, every 2 seconds here"
first=$(newest_run)
sleep 5
added=$(sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB' AND Id > $first;")
if [ "$added" -lt 1 ] || [ "$added" -gt 4 ]; then echo "Expected 1 to 4 runs recorded in 5 seconds, got $added."; exit 1; fi

echo "9. The run that removes a sandbox records exactly what it removed"
# Runs from here on: earlier steps removed untouched sandboxes too, with the same summary.
before_b=$(newest_run)
expect "$(post "$work/b" /api/auth/sign-out)" 204
# Sandbox B, untouched: 2 tenants, 5 users, and their 6 audit entries, 58 customers and 8 memberships.
removed_b="Id > $before_b AND Summary = N'{\"tenants\":2,\"users\":5,\"rows\":{\"dbo.AuditLog\":6,\"dbo.Customers\":58,\"dbo.TenantUsers\":8,\"dbo.PasswordResetTokens\":0}}'"
wait_for_sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB' AND Succeeded = 1 AND $removed_b;" 1
sleep 3
expect "$(sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB' AND $removed_b;")" 1
expect "$(sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE FinishedAt < StartedAt OR Summary IS NULL;")" 0

echo "10. While another instance holds the cleanup lock, a run is skipped and records nothing"
$SQLCMD -Q "DECLARE @r int; EXEC @r = sp_getapplock @Resource = N'DemoSandboxCleanup', @LockMode = 'Exclusive', @LockOwner = 'Session'; WAITFOR DELAY '00:00:09';" &
holder=$!
sleep 3
held=$(newest_run)
sleep 4
expect "$(newest_run)" "$held"
wait "$holder"
wait_for_sql "SELECT CASE WHEN MAX(Id) > $held THEN 'more' ELSE 'same' END FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB';" more

echo "11. A run that fails is recorded as failed, with the error's type and number and nothing more"
expect "$(start_demo "$work/c")" 204
expect "$(status "$work/c" "$BASE/api/auth/me")" 200
c_demo=$(tenant_id Demo)
# Something cleanup doesn't know about still points at the tenant, so deleting it fails
# (error 547, a foreign key). The API checks for such tables when it starts; this one is made
# after that. Not named TenantId, so the Row-Level Security check doesn't see it either.
sql "CREATE TABLE dbo.ProbeBlocksCleanup (Blocked int NOT NULL CONSTRAINT FK_ProbeBlocksCleanup FOREIGN KEY REFERENCES dbo.Tenants (Id));
  INSERT INTO dbo.ProbeBlocksCleanup (Blocked) VALUES ($c_demo);"
expect "$(post "$work/c" /api/auth/sign-out)" 204
wait_for_sql "SELECT TOP (1) CONCAT(Succeeded, '|', Error) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB' ORDER BY Id DESC;" "0|SqlException 547"
echo "    The dashboard says it failed, and not why"
expect "$(dash "$work/ro" jobs)" 200
expect "$(json '.jobs[0].lastRun.succeeded')" false
if grep -Eqi 'exception|error|ProbeBlocksCleanup' "$body"; then echo "The response says more than that the run failed:"; cat "$body"; exit 1; fi
echo "    It has a summary all the same: what it removed before it failed"
expect "$(sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB' AND Succeeded = 0 AND JSON_VALUE(Summary, '\$.tenants') IS NULL;")" 0
sql "DROP TABLE dbo.ProbeBlocksCleanup;"
wait_for_sql "SELECT COUNT(*) FROM dbo.Tenants WHERE Id = $c_demo;" 0
wait_for_sql "SELECT TOP (1) CONCAT(Succeeded, '|', Error) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB' ORDER BY Id DESC;" "1|"

echo "12. Only the newest 100 runs of a job are kept, and another job's runs are left alone"
oldest=$(sql "SELECT MAX(Id) FROM dbo.BackgroundJobRuns;")
sql "INSERT INTO dbo.BackgroundJobRuns (JobName, StartedAt, Succeeded) SELECT '$JOB', SYSUTCDATETIME(), 1 FROM GENERATE_SERIES(1, 150);
  INSERT INTO dbo.BackgroundJobRuns (JobName, StartedAt, Succeeded) SELECT 'ProbeOtherJob', SYSUTCDATETIME(), 1 FROM GENERATE_SERIES(1, 120);"
wait_for_sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB';" 100
sleep 3
expect "$(runs)" 100
expect "$(sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE JobName = 'ProbeOtherJob';")" 120
# The 100 kept are the newest: every run from before the 150 is gone, and the newest row is a
# real run (the 150 made here have no summary).
expect "$(sql "SELECT COUNT(*) FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB' AND Id <= $oldest;")" 0
expect "$(sql "SELECT TOP (1) CASE WHEN Summary IS NULL THEN 'made here' ELSE 'a run' END FROM dbo.BackgroundJobRuns WHERE JobName = '$JOB' ORDER BY Id DESC;")" "a run"
sql "DELETE FROM dbo.BackgroundJobRuns WHERE JobName = 'ProbeOtherJob';"

expect "$(post "$work/a" /api/auth/sign-out)" 204
echo "All dashboard checks passed."
