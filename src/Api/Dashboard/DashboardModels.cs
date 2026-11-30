using System;
using System.Collections.Generic;
using DashboardStarter.Api.Audit;

namespace DashboardStarter.Api.Dashboard;

/// <summary>GET /api/dashboard/customers: the customer cards and the chart.</summary>
/// <param name="Total">The tenant's live customers. Deleted ones aren't counted.</param>
/// <param name="AddedLast30Days">Live customers added on the days in <paramref name="Days"/>: always the sum of its bars.</param>
/// <param name="TimeZone">The zone the days are in, as the request named it, or UTC.</param>
/// <param name="Days">30 days, oldest first, ending today in that zone. A day with none is there with 0.</param>
public sealed record DashboardCustomersResponse(int Total, int AddedLast30Days, string TimeZone, IReadOnlyList<DayCount> Days);

/// <param name="Date">The calendar day, as yyyy-MM-dd.</param>
/// <param name="Added">Live customers created that day.</param>
public sealed record DayCount(DateOnly Date, int Added);

/// <summary>GET /api/dashboard/activity: the audit log's card and the newest entries.</summary>
/// <param name="ChangesLast7Days">Audit entries in the last 7 days (7 times 24 hours, back from now).</param>
/// <param name="Since">UTC. Where those 7 days start.</param>
/// <param name="FirstEntryAt">
/// UTC. The tenant's oldest entry, or null with an empty log. When it's later than
/// <paramref name="Since"/>, the count doesn't cover the whole 7 days: the log has no entries
/// from before it existed (there's no backfill), and the page says so.
/// </param>
/// <param name="Recent">The newest entries, newest first, exactly as GET /api/audit returns them.</param>
public sealed record DashboardActivityResponse(
  int ChangesLast7Days, DateTime Since, DateTime? FirstEntryAt, IReadOnlyList<AuditEntryResponse> Recent);

/// <summary>GET /api/dashboard/jobs: the background jobs this app runs. Empty when it runs none.</summary>
public sealed record DashboardJobsResponse(IReadOnlyList<JobStatusResponse> Jobs);

/// <summary>One background job and its last run. Site-wide numbers, the same for every tenant.</summary>
/// <param name="Name">The job's name in dbo.BackgroundJobRuns.</param>
/// <param name="IntervalSeconds">How often it runs.</param>
/// <param name="LastRun">Null if it hasn't run yet.</param>
/// <param name="NextRunDue">
/// UTC. The last run's start plus the interval, or null before the first run. About, not exactly:
/// each instance of the app has its own timer, and a restart runs the job at once.
/// </param>
public sealed record JobStatusResponse(string Name, int IntervalSeconds, JobLastRun? LastRun, DateTime? NextRunDue);

/// <summary>
/// A job's last run. A failed run says only that it failed: what went wrong is in the log, for
/// the people who run the app, never in a response.
/// </summary>
/// <param name="StartedAt">UTC.</param>
/// <param name="FinishedAt">UTC.</param>
/// <param name="Removed">What the run removed. Counts only.</param>
public sealed record JobLastRun(DateTime StartedAt, DateTime FinishedAt, bool Succeeded, JobRemoved? Removed);

/// <param name="Tenants">Demo tenants. A sandbox is two.</param>
/// <param name="Users">Demo users: visitors and their sample members.</param>
/// <param name="Rows">Every other row they owned: memberships, customers, audit entries.</param>
public sealed record JobRemoved(int Tenants, int Users, int Rows);
