using System;
using System.Threading;
using System.Threading.Tasks;
using DashboardStarter.Api.Database;
using DashboardStarter.Api.Hosting;
using DashboardStarter.Db.Scripts;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace DashboardStarter.Api.Health;

/// <summary>
/// Reports whether the API is up and can reach the database. Returns 200 when healthy
/// and 503 when the database can't be reached, so a load balancer can use it as-is.
/// Every response says which build is running; server and migration details are Development only.
/// Public: load balancers and the deploy pipeline call it without signing in.
/// </summary>
/// <remarks>
/// Three addresses. <c>/api/health</c> is the one for people and the deploy: status plus the
/// build, shown on the Health page. <c>/api/health/live</c> and <c>/api/health/ready</c> are
/// for machines, and answer the two questions a platform asks separately (below).
/// </remarks>
[ApiController]
[AllowAnonymous]
[Route("api/health")]
public sealed class HealthController : ControllerBase
{
  private readonly SqlConnectionFactory _connectionFactory;
  private readonly IWebHostEnvironment _environment;
  private readonly ILogger<HealthController> _logger;

  public HealthController(
    SqlConnectionFactory connectionFactory,
    IWebHostEnvironment environment,
    ILogger<HealthController> logger)
  {
    _connectionFactory = connectionFactory;
    _environment = environment;
    _logger = logger;
  }

  [HttpGet]
  public async Task<ActionResult<HealthResponse>> Get(CancellationToken cancellationToken)
  {
    DatabaseHealth database = await CheckDatabaseAsync(cancellationToken);
    string status = database.Reachable ? "Healthy" : "Unhealthy";

    HealthResponse response = _environment.IsDevelopment()
      ? new HealthResponse(status, BuildInfo.Current, DateTime.UtcNow, database)
      : new HealthResponse(status, BuildInfo.Current);

    if (!database.Reachable)
    {
      return StatusCode(StatusCodes.Status503ServiceUnavailable, response);
    }

    return Ok(response);
  }

  /// <summary>
  /// Liveness: is the process up and answering? Never touches the database, so it stays 200
  /// while the database is down or paused. This is the one to give a platform that restarts
  /// or replaces an instance that fails its probe (App Service's health check path, a
  /// Kubernetes liveness probe): restarting the app doesn't fix a database, and a probe that
  /// queries one every minute keeps a serverless database from ever pausing.
  /// </summary>
  [HttpGet("live")]
  public ActionResult<ProbeResponse> Live()
  {
    return Ok(new ProbeResponse("Healthy"));
  }

  /// <summary>
  /// Readiness: can this instance serve a request right now, which here means "can it reach
  /// the database"? 200 or 503, and nothing else in the body. For a load balancer deciding
  /// where to send traffic, and for an uptime monitor.
  /// </summary>
  [HttpGet("ready")]
  public async Task<ActionResult<ProbeResponse>> Ready(CancellationToken cancellationToken)
  {
    try
    {
      await using SqlConnection connection = await _connectionFactory.OpenAsync(cancellationToken);
      await connection.ExecuteScalarAsync<int>(new CommandDefinition("SELECT 1;", cancellationToken: cancellationToken));
      return Ok(new ProbeResponse("Healthy"));
    }
    catch (SqlException exception)
    {
      _logger.LogWarning(exception, "Readiness check couldn't reach the database.");
      return StatusCode(StatusCodes.Status503ServiceUnavailable, new ProbeResponse("Unhealthy"));
    }
  }

  private async Task<DatabaseHealth> CheckDatabaseAsync(CancellationToken cancellationToken)
  {
    const string sql = """
      SELECT
        CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(128)) AS ServerVersion,
        (SELECT TOP (1) ScriptName FROM dbo.SchemaVersions ORDER BY ScriptName DESC) AS SchemaVersion,
        (SELECT COUNT(*) FROM dbo.SchemaVersions) AS AppliedMigrations,
        CAST(SESSION_CONTEXT(N'TenantId') AS int) AS SessionTenantId;
      """;

    int expectedMigrations = ScriptCatalog.Migrations.Count;
    try
    {
      await using SqlConnection connection = await _connectionFactory.OpenAsync(cancellationToken);
      SchemaRow row = await connection.QuerySingleAsync<SchemaRow>(
        new CommandDefinition(sql, cancellationToken: cancellationToken));

      return new DatabaseHealth(
        true, row.ServerVersion, row.SchemaVersion, row.AppliedMigrations, expectedMigrations, row.SessionTenantId);
    }
    catch (SqlException exception)
    {
      _logger.LogWarning(exception, "Health check couldn't reach the database.");
      return new DatabaseHealth(false, null, null, 0, expectedMigrations, null);
    }
  }

  private sealed record SchemaRow(string ServerVersion, string? SchemaVersion, int AppliedMigrations, int? SessionTenantId);
}
