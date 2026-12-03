using System;
using System.Diagnostics;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

namespace DashboardStarter.Api.Hosting;

/// <summary>
/// OpenTelemetry: traces and metrics, sent with OTLP to whatever collects them. Off unless
/// <c>OTEL_EXPORTER_OTLP_ENDPOINT</c> is set, and with it unset none of this is registered:
/// no listeners, no exporter, no background work.
/// </summary>
/// <remarks>
/// <para>
/// <b>Why OTLP only.</b> It's the protocol every tracing product and the OpenTelemetry
/// Collector accept, so the app never names a vendor. Where the data goes is one environment
/// variable; changing your mind later is changing that variable, not this code.
/// </para>
/// <para>
/// <b>What a trace is here.</b> One request to /api is one trace: a span for the request, and
/// under it a span for each SQL command and each outgoing HTTP call (the email service, Azure
/// storage). Its trace id is the request id a 500 answers with and the TraceId on the
/// request's log lines (RequestId.cs), so an error report, the log and the trace all meet.
/// The request's span also carries the signed-in user's id and the current tenant's id, as
/// <c>user.id</c> and <c>tenant.id</c> (RequestLogScopeMiddleware.cs, beside the same two ids
/// in the log scope): ids only, never a name or an email.
/// </para>
/// <para>
/// <b>Background jobs are traces too.</b> Each run of a job is one span from <see cref="Jobs"/>,
/// named for the job, with the run's SQL commands under it. Without it they'd arrive as loose
/// spans with nothing to say which run they belonged to.
/// </para>
/// <para>
/// <b>What never goes into a trace.</b> Query string values (the library records
/// <c>?search=Redacted</c>), SQL parameter values (the SQL text is recorded, and ours only
/// ever has parameter names in it), request and response bodies, headers, cookies. Both of
/// the first two are the libraries' defaults, and each has an environment variable that turns
/// it off. Don't set those.
/// </para>
/// <para>
/// <b>Logs stay on the console.</b> They already carry the trace id, and the host collects
/// standard output. Sending them over OTLP as well would mean two copies and a second place
/// to keep secrets out of.
/// </para>
/// <para>
/// The standard <c>OTEL_*</c> variables do the rest, read by the exporter itself:
/// OTEL_EXPORTER_OTLP_HEADERS (an API key, so it's a secret), OTEL_EXPORTER_OTLP_PROTOCOL,
/// OTEL_TRACES_SAMPLER and OTEL_TRACES_SAMPLER_ARG (every request is traced unless you say
/// otherwise), OTEL_SERVICE_NAME.
/// </para>
/// </remarks>
public static class TelemetrySetup
{
  public const string EndpointVariable = "OTEL_EXPORTER_OTLP_ENDPOINT";

  /// <summary>
  /// Where a background job's run starts its span (SandboxCleanupService.cs). With telemetry
  /// off nothing listens, and <see cref="ActivitySource.StartActivity(string, ActivityKind)"/>
  /// returns null, so a job writes <c>activity?.SetTag(...)</c>.
  /// </summary>
  public static readonly ActivitySource Jobs = new("DashboardStarter.Api.Jobs");

  private const string DefaultServiceName = "dashboard-starter";

  public static void AddTelemetry(IServiceCollection services, IConfiguration configuration)
  {
    TelemetryStatus status = Read(configuration);
    services.AddSingleton(status);
    services.AddSingleton<TelemetryCheck>();
    if (!status.Enabled)
    {
      return;
    }

    string serviceName = configuration["OTEL_SERVICE_NAME"] is { Length: > 0 } name ? name : DefaultServiceName;

    services.AddOpenTelemetry()
      .ConfigureResource(resource => resource.AddService(serviceName, serviceVersion: BuildInfo.Current.Number))
      .WithTracing(tracing => tracing
        .AddAspNetCoreInstrumentation(options => options.Filter = IsWorthTracing)
        .AddHttpClientInstrumentation()
        .AddSqlClientInstrumentation()
        .AddSource(Jobs.Name)
        .AddOtlpExporter())
      .WithMetrics(metrics => metrics
        .AddAspNetCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddSqlClientInstrumentation()
        // .NET's own runtime numbers (garbage collection, thread pool, exceptions). Built in
        // since .NET 9, so naming the meter is all it takes.
        .AddMeter("System.Runtime")
        .AddOtlpExporter());
  }

  /// <summary>
  /// API requests, minus the health endpoints. A probe every minute per instance and every
  /// file the page loads would be most of the traces and none of the interest.
  /// </summary>
  private static bool IsWorthTracing(HttpContext context)
  {
    PathString path = context.Request.Path;
    return path.StartsWithSegments("/api") && !path.StartsWithSegments("/api/health");
  }

  private static TelemetryStatus Read(IConfiguration configuration)
  {
    string? endpoint = configuration[EndpointVariable];
    if (string.IsNullOrWhiteSpace(endpoint))
    {
      return new TelemetryStatus(false, null, null);
    }

    if (!Uri.TryCreate(endpoint, UriKind.Absolute, out Uri? uri) || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
    {
      return new TelemetryStatus(false, null, $"{EndpointVariable} must be an http or https address, such as http://localhost:4317.");
    }

    return new TelemetryStatus(true, uri.Host, null);
  }
}

/// <param name="Enabled">Whether traces and metrics are being sent.</param>
/// <param name="Host">The collector's host name, for the startup log line. Never the whole address: it can hold a key.</param>
/// <param name="Problem">Why the setting can't work, or null.</param>
public sealed record TelemetryStatus(bool Enabled, string? Host, string? Problem);

/// <summary>
/// Runs once at startup, like the email check: says whether telemetry is on, and stops the app
/// when the address it was given can't be one.
/// </summary>
public sealed class TelemetryCheck
{
  private readonly TelemetryStatus _status;
  private readonly ILogger<TelemetryCheck> _logger;

  public TelemetryCheck(TelemetryStatus status, ILogger<TelemetryCheck> logger)
  {
    _status = status;
    _logger = logger;
  }

  /// <summary>Returns true if the app can start.</summary>
  public bool Run()
  {
    if (_status.Problem is not null)
    {
      _logger.LogCritical("Telemetry settings are invalid: {Problem}", _status.Problem);
      return false;
    }

    if (_status.Enabled)
    {
      _logger.LogInformation("Telemetry: sending traces and metrics over OTLP to {Host}.", _status.Host);
    }
    else
    {
      _logger.LogInformation("Telemetry: off. Set {Variable} to send traces and metrics to a collector.", TelemetrySetup.EndpointVariable);
    }

    return true;
  }
}
