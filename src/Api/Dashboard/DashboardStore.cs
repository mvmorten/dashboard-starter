using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using DashboardStarter.Api.Audit;
using DashboardStarter.Api.Database;
using DashboardStarter.Api.Demo;
using DashboardStarter.Api.Jobs;
using Dapper;
using Microsoft.Data.SqlClient;

namespace DashboardStarter.Api.Dashboard;

/// <summary>
/// The numbers on the dashboard home. Each method is one section of the page and one round trip
/// to the database.
/// </summary>
/// <remarks>
/// Like every query on a tenant-owned table: the tenant is a parameter from the session
/// (WHERE TenantId = @TenantId), Row-Level Security filters on the same tenant as a safety net,
/// and customers are counted with DeletedAt IS NULL, written as a literal so the filtered
/// indexes match. Nothing is cached: with the indexes named below, each section is a few
/// milliseconds for a tenant with 100,000 customers.
/// </remarks>
public sealed class DashboardStore
{
  /// <summary>How many of the newest audit entries the page shows.</summary>
  public const int RecentEntries = 8;

  /// <summary>The audit card's window, in days: 7 times 24 hours, back from now.</summary>
  public const int ActivityDays = 7;

  private readonly SqlConnectionFactory _connectionFactory;
  private readonly AuditStore _audit;

  public DashboardStore(SqlConnectionFactory connectionFactory, AuditStore audit)
  {
    _connectionFactory = connectionFactory;
    _audit = audit;
  }

  /// <summary>
  /// The tenant's live customers, and how many were added on each of <paramref name="days"/>.
  /// </summary>
  /// <remarks>
  /// The days go in as one JSON parameter and OPENJSON turns them back into rows, so a day with
  /// no customers is still a row, with 0. Each day is a range of CreatedAt, which
  /// IX_Customers_TenantId_CreatedAt (0015, 0021) answers with a seek: the chart reads the customers
  /// of those 30 days, not the tenant's. The total counts the tenant's live rows in the
  /// narrowest index that has them all.
  /// </remarks>
  public async Task<DashboardCustomersResponse> CustomersAsync(
    int tenantId, string timeZone, IReadOnlyList<DayBucket> days, CancellationToken cancellationToken)
  {
    const string sql = """
      SELECT COUNT(*)
      FROM dbo.Customers
      WHERE TenantId = @TenantId
        AND DeletedAt IS NULL;

      SELECT d.Number, COUNT(c.Id) AS Added
      FROM OPENJSON(@Days)
        WITH (
          Number int '$.Number',
          StartsAt datetime2 '$.StartsAt',
          EndsAt datetime2 '$.EndsAt'
        ) AS d
      LEFT JOIN dbo.Customers AS c
        ON c.TenantId = @TenantId
        AND c.DeletedAt IS NULL
        AND c.CreatedAt >= d.StartsAt
        AND c.CreatedAt < d.EndsAt
      GROUP BY d.Number
      ORDER BY d.Number;
      """;

    // Times without a zone marker, as datetime2 holds them: UTC.
    string daysJson = JsonSerializer.Serialize(days.Select((day, number) => new
    {
      Number = number,
      StartsAt = day.StartsAt.ToString("s", CultureInfo.InvariantCulture),
      EndsAt = day.EndsAt.ToString("s", CultureInfo.InvariantCulture),
    }));

    await using SqlConnection connection = await _connectionFactory.OpenAsync(cancellationToken);
    await using SqlMapper.GridReader results = await connection.QueryMultipleAsync(
      new CommandDefinition(sql, new { TenantId = tenantId, Days = daysJson }, cancellationToken: cancellationToken));
    int total = await results.ReadSingleAsync<int>();
    List<DayCount> counts = (await results.ReadAsync<(int Number, int Added)>())
      .Select(row => new DayCount(days[row.Number].Day, row.Added))
      .ToList();
    return new DashboardCustomersResponse(total, counts.Sum(day => day.Added), timeZone, counts);
  }

  /// <summary>
  /// How many audit entries the tenant has from the last <see cref="ActivityDays"/> days, when
  /// its log starts, and its newest entries.
  /// </summary>
  /// <remarks>
  /// The window is the database's clock minus 7 days, so no time zone comes into it. Both
  /// numbers are seeks on IX_AuditLog_TenantId_OccurredAt (0020). The entries are the audit
  /// page's own query (<see cref="AuditStore.ListAsync"/>), so they read the same in both places.
  /// </remarks>
  public async Task<DashboardActivityResponse> ActivityAsync(int tenantId, CancellationToken cancellationToken)
  {
    const string sql = """
      DECLARE @Since datetime2 = DATEADD(day, -@Days, SYSUTCDATETIME());

      SELECT
        @Since AS Since,
        (SELECT COUNT(*) FROM dbo.AuditLog WHERE TenantId = @TenantId AND OccurredAt >= @Since) AS Changes,
        (SELECT MIN(OccurredAt) FROM dbo.AuditLog WHERE TenantId = @TenantId) AS FirstEntryAt;
      """;

    (DateTime since, int changes, DateTime? firstEntryAt) = await QueryCountsAsync();
    AuditListResponse newest = await _audit.ListAsync(
      tenantId, new AuditQuery(EntityType: null, EntityId: null, UserId: null, Page: 1), cancellationToken, RecentEntries);
    return new DashboardActivityResponse(changes, since, firstEntryAt, newest.Items);

    async Task<(DateTime Since, int Changes, DateTime? FirstEntryAt)> QueryCountsAsync()
    {
      await using SqlConnection connection = await _connectionFactory.OpenAsync(cancellationToken);
      return await connection.QuerySingleAsync<(DateTime, int, DateTime?)>(
        new CommandDefinition(sql, new { TenantId = tenantId, Days = ActivityDays }, cancellationToken: cancellationToken));
    }
  }

  /// <summary>
  /// The sandbox cleanup's last run (<see cref="SandboxCleanup"/>), from dbo.BackgroundJobRuns:
  /// whichever instance ran it, and whether or not this one has restarted since.
  /// </summary>
  public async Task<JobStatusResponse> CleanupJobAsync(TimeSpan interval, CancellationToken cancellationToken)
  {
    await using SqlConnection connection = await _connectionFactory.OpenAsync(cancellationToken);
    JobRun? run = await JobRuns.LastAsync(connection, SandboxCleanup.JobName, cancellationToken);
    if (run is null)
    {
      return new JobStatusResponse(SandboxCleanup.JobName, (int)interval.TotalSeconds, LastRun: null, NextRunDue: null);
    }

    CleanupSummary? summary = JobRuns.ReadSummary<CleanupSummary>(run);
    JobRemoved? removed = summary is null ? null : new JobRemoved(summary.Tenants, summary.Users, summary.OtherRows);
    return new JobStatusResponse(
      SandboxCleanup.JobName,
      (int)interval.TotalSeconds,
      new JobLastRun(run.StartedAt, run.FinishedAt, run.Succeeded, removed),
      run.StartedAt + interval);
  }
}
