using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using DashboardStarter.Api.Auth;
using DashboardStarter.Api.Demo;
using DashboardStarter.Db.Authorization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace DashboardStarter.Api.Dashboard;

/// <summary>
/// The dashboard home's data, for the current tenant. One endpoint per permission, not one for
/// the whole page: each section's rule is the same <c>[Authorize(Policy = ...)]</c> line as
/// everywhere else, a section someone may not see is a plain 403 rather than a field quietly
/// left out, and one section failing doesn't take the others with it.
/// </summary>
/// <remarks>
/// Read-only. The page asks only for the sections its user can see
/// (src/Web/src/auth/permissions.ts), but that's a courtesy: these attributes are the check.
/// </remarks>
[ApiController]
[Route("api/dashboard")]
public sealed class DashboardController : ControllerBase
{
  /// <summary>The chart's days: today and the 29 before it.</summary>
  public const int ChartDays = 30;

  private readonly DashboardStore _dashboard;
  private readonly DemoOptions _demoOptions;

  public DashboardController(DashboardStore dashboard, IOptions<DemoOptions> demoOptions)
  {
    _dashboard = dashboard;
    _demoOptions = demoOptions.Value;
  }

  /// <summary>
  /// Live customers, and customers added per day for the last 30 days.
  /// <paramref name="timeZone"/>: the viewer's IANA zone ("America/Denver"), which decides where
  /// each day starts and ends; none for UTC.
  /// </summary>
  /// <remarks>
  /// A zone it doesn't know is a 400 that names the field, like an unknown sort on the Customers
  /// list: never a quiet fallback to UTC, which would put customers on the wrong day.
  /// </remarks>
  [HttpGet("customers")]
  [Authorize(Policy = Permissions.CustomersView)]
  public async Task<ActionResult<DashboardCustomersResponse>> Customers([FromQuery] string? timeZone, CancellationToken cancellationToken)
  {
    // An empty value is the same as leaving it out.
    if (string.IsNullOrEmpty(timeZone))
    {
      timeZone = "UTC";
    }

    TimeZoneInfo? zone = DayBuckets.FindZone(timeZone);
    if (zone is null)
    {
      Dictionary<string, string[]> errors = new()
      {
        ["timeZone"] = ["Use a time zone name like America/Denver or Europe/Copenhagen, or leave it out for UTC."],
      };
      return ValidationProblem(new ValidationProblemDetails(errors)
      {
        Status = StatusCodes.Status400BadRequest,
        Title = "Some fields need another look",
      });
    }

    // The app's clock only picks which calendar day is "today". What's counted on each day is
    // decided by the database, from CreatedAt.
    IReadOnlyList<DayBucket> days = DayBuckets.Last(ChartDays, DateTime.UtcNow, zone);
    return Ok(await _dashboard.CustomersAsync(CurrentTenantId(), timeZone, days, cancellationToken));
  }

  /// <summary>
  /// Changes in the last 7 days and the newest audit entries. It's the audit log, so it needs
  /// what the audit page needs.
  /// </summary>
  [HttpGet("activity")]
  [Authorize(Policy = Permissions.AuditView)]
  public async Task<ActionResult<DashboardActivityResponse>> Activity(CancellationToken cancellationToken)
  {
    return Ok(await _dashboard.ActivityAsync(CurrentTenantId(), cancellationToken));
  }

  /// <summary>
  /// The background jobs' last runs: the demo sandbox cleanup, when sandboxes are on. With
  /// sandboxes off the service doesn't run, and the list is empty.
  /// </summary>
  /// <remarks>
  /// No permission beyond being signed in (the fallback policy), on purpose. The job is
  /// site-wide, not a tenant's, and there's no site-wide admin role to ask for. What it returns
  /// is the same for everyone and holds counts only: no tenant, no user, no error text. A fork
  /// whose job says something about one tenant's data should give that job a permission.
  /// </remarks>
  [HttpGet("jobs")]
  public async Task<ActionResult<DashboardJobsResponse>> Jobs(CancellationToken cancellationToken)
  {
    if (!_demoOptions.SandboxesEnabled)
    {
      return Ok(new DashboardJobsResponse([]));
    }

    return Ok(new DashboardJobsResponse([await _dashboard.CleanupJobAsync(_demoOptions.CleanupInterval, cancellationToken)]));
  }

  // The permission policies only pass with a current tenant (no tenant, no permissions).
  private int CurrentTenantId()
  {
    return AuthClaims.GetTenantId(User) ?? throw new InvalidOperationException("Dashboard endpoint reached without a current tenant.");
  }
}
