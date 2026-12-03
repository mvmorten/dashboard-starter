using System;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using DashboardStarter.Api.Hosting;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DashboardStarter.Api.Demo;

/// <summary>
/// Background work in this starter: removes expired demo sandboxes once at startup, then every
/// <see cref="DemoOptions.CleanupInterval"/>. Registered only when sandboxes are on (Program.cs).
/// </summary>
/// <remarks>
/// <para>
/// A <see cref="BackgroundService"/> runs for the life of the app, beside the requests. It uses
/// <see cref="PeriodicTimer"/>, which is built in: no scheduling library. A run that fails is
/// logged and the timer carries on, so one bad night doesn't stop cleanup for good.
/// </para>
/// <para>
/// Every instance of the app runs this. <see cref="SandboxCleanup"/> takes a database lock, so
/// only one of them cleans at a time and the others skip that run.
/// </para>
/// <para>
/// <b>When the app stops mid-run.</b> A graceful stop cancels <c>stoppingToken</c>: the tenant
/// being deleted rolls back, the lock is released, and the run records nothing. A hard stop
/// (the platform's SIGKILL, a crash) ends the database sessions, and SQL Server does the same
/// on its side: the open transaction rolls back and the session's app lock goes with it. Either
/// way every tenant is deleted whole or not at all, and the next run picks up what's left.
/// </para>
/// <para>
/// With telemetry on, each run is a trace of its own (<see cref="TelemetrySetup.Jobs"/>), and
/// its log lines carry that trace's id as TraceId, as a request's do.
/// </para>
/// </remarks>
public sealed class SandboxCleanupService : BackgroundService
{
  private readonly SandboxCleanup _cleanup;
  private readonly DemoOptions _options;
  private readonly ILogger<SandboxCleanupService> _logger;

  public SandboxCleanupService(SandboxCleanup cleanup, IOptions<DemoOptions> options, ILogger<SandboxCleanupService> logger)
  {
    _cleanup = cleanup;
    _options = options.Value;
    _logger = logger;
  }

  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    _logger.LogInformation("Demo cleanup: every {Interval}, and now.", _options.CleanupInterval);
    using PeriodicTimer timer = new(_options.CleanupInterval);
    try
    {
      do
      {
        await RunOnceAsync(stoppingToken);
      }
      while (await timer.WaitForNextTickAsync(stoppingToken));
    }
    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
    {
      // The app is shutting down.
    }
  }

  private async Task RunOnceAsync(CancellationToken stoppingToken)
  {
    // The run's span: the parent of every SQL command the run sends. Counts only, like the
    // run's row in dbo.BackgroundJobRuns. Null when telemetry is off.
    using Activity? activity = TelemetrySetup.Jobs.StartActivity(SandboxCleanup.JobName);
    try
    {
      CleanupResult result = await _cleanup.RunAsync(stoppingToken);
      activity?.SetTag("job.ran", result.Ran);
      activity?.SetTag("job.tenants_removed", result.Tenants);
      activity?.SetTag("job.users_removed", result.Users);
      activity?.SetTag("job.rows_removed", result.Rows);
    }
    catch (Exception exception) when (exception is not OperationCanceledException)
    {
      // The exception's type, never its message: SQL Server's can quote row values.
      activity?.SetStatus(ActivityStatusCode.Error);
      activity?.SetTag("error.type", exception.GetType().FullName);
      _logger.LogError(exception, "Demo cleanup failed. It runs again in {Interval}.", _options.CleanupInterval);
    }
  }
}
