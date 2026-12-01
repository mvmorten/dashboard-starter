using System;
using System.Collections.Generic;
using DashboardStarter.Api.Auth;
using DashboardStarter.Api.Demo;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DashboardStarter.Api.Hosting;

/// <summary>
/// Runs once at startup, like the schema, Data Protection and email checks: a setting that
/// can't work stops the app with a message naming it, instead of failing the first request
/// that happens to use it.
/// </summary>
/// <remarks>
/// <para>
/// Every number here is one a wrong value breaks at run time, not at startup: a rate limit of
/// 0 throws on the first sign-in, a session check of 0 seconds throws on the first signed-in
/// request. An environment variable with a typo ("6O") doesn't get this far: binding it to an
/// int throws while Program.cs reads the section.
/// </para>
/// <para>
/// Two settings can't be wrong but can be missing where they matter, so in Production their
/// absence is a warning: without CanonicalHost the app answers on any host name, and without
/// forwarded headers behind a proxy that ends TLS it never sees HTTPS (no HSTS header, a 500
/// when it tries to set a Secure cookie) and every visitor shares one rate limit.
/// </para>
/// </remarks>
public sealed class SettingsCheck
{
  private readonly AuthOptions _auth;
  private readonly PasswordResetOptions _passwordReset;
  private readonly DemoOptions _demo;
  private readonly RequestLimitOptions _requestLimits;
  private readonly IConfiguration _configuration;
  private readonly IHostEnvironment _environment;
  private readonly ILogger<SettingsCheck> _logger;

  public SettingsCheck(
    IOptions<AuthOptions> auth,
    IOptions<PasswordResetOptions> passwordReset,
    IOptions<DemoOptions> demo,
    IOptions<RequestLimitOptions> requestLimits,
    IConfiguration configuration,
    IHostEnvironment environment,
    ILogger<SettingsCheck> logger)
  {
    _auth = auth.Value;
    _passwordReset = passwordReset.Value;
    _demo = demo.Value;
    _requestLimits = requestLimits.Value;
    _configuration = configuration;
    _environment = environment;
    _logger = logger;
  }

  /// <summary>Returns true if the app can start.</summary>
  public bool Run()
  {
    IReadOnlyList<string> problems = Problems(_auth, _passwordReset, _demo, _requestLimits);
    foreach (string problem in problems)
    {
      _logger.LogCritical("A setting can't work: {Problem}", problem);
    }

    if (problems.Count > 0)
    {
      return false;
    }

    if (_environment.IsProduction())
    {
      WarnAboutMissingProductionSettings();
    }

    return true;
  }

  /// <summary>
  /// One line per setting that can't work, naming it the way an environment variable does
  /// (Auth__SessionHours). Empty when everything is fine.
  /// </summary>
  public static IReadOnlyList<string> Problems(
    AuthOptions auth,
    PasswordResetOptions passwordReset,
    DemoOptions demo,
    RequestLimitOptions requestLimits)
  {
    List<string> problems = [];

    AtLeastOne(problems, "Auth__SessionHours", auth.SessionHours);
    AtLeastOne(problems, "Auth__SessionCheckSeconds", auth.SessionCheckSeconds);
    AtLeastOne(problems, "Auth__MaxFailedSignIns", auth.MaxFailedSignIns);
    AtLeastOne(problems, "Auth__LockoutMinutes", auth.LockoutMinutes);
    AtLeastOne(problems, "Auth__SignInPermitLimit", auth.SignInPermitLimit);
    AtLeastOne(problems, "Auth__SignInWindowSeconds", auth.SignInWindowSeconds);

    AtLeastOne(problems, "PasswordReset__TokenLifetimeSeconds", passwordReset.TokenLifetimeSeconds);
    AtLeastOne(problems, "PasswordReset__MaxEmailsPerHour", passwordReset.MaxEmailsPerHour);
    AtLeastOne(problems, "PasswordReset__PermitLimit", passwordReset.PermitLimit);
    AtLeastOne(problems, "PasswordReset__WindowSeconds", passwordReset.WindowSeconds);

    // Checked with sandboxes off too: turning them on later shouldn't be when a typo shows.
    AtLeastOne(problems, "Demo__SandboxHours", demo.SandboxHours);
    AtLeastOne(problems, "Demo__SandboxIdleMinutes", demo.SandboxIdleMinutes);
    AtLeastOne(problems, "Demo__MaxActiveSandboxes", demo.MaxActiveSandboxes);
    AtLeastOne(problems, "Demo__SandboxPermitLimit", demo.SandboxPermitLimit);
    AtLeastOne(problems, "Demo__SandboxWindowMinutes", demo.SandboxWindowMinutes);
    AtLeastOne(problems, "Demo__MaxCustomersPerTenant", demo.MaxCustomersPerTenant);
    if (demo.CleanupInterval <= TimeSpan.Zero)
    {
      problems.Add($"Demo__CleanupInterval is {demo.CleanupInterval}. It must be longer than zero, such as 01:00:00.");
    }

    AtLeastOne(problems, "RequestLimits__UserPermitLimit", requestLimits.UserPermitLimit);
    AtLeastOne(problems, "RequestLimits__UserWindowSeconds", requestLimits.UserWindowSeconds);

    // Small enough to refuse the app's own forms is a setting that can't work either: the
    // largest body is a customer with 2,000 characters of notes, a few kilobytes as JSON.
    if (requestLimits.MaxBodyBytes < 16 * 1024)
    {
      problems.Add($"RequestLimits__MaxBodyBytes is {requestLimits.MaxBodyBytes}. It must be 16384 (16 KB) or more.");
    }

    return problems;
  }

  private static void AtLeastOne(List<string> problems, string name, int value)
  {
    if (value < 1)
    {
      problems.Add($"{name} is {value}. It must be 1 or more.");
    }
  }

  private void WarnAboutMissingProductionSettings()
  {
    if (string.IsNullOrWhiteSpace(_configuration["CanonicalHost"]))
    {
      _logger.LogWarning(
        "CanonicalHost isn't set, so the app answers on any host name, and a sign-in on one doesn't count on another. "
          + "Set CanonicalHost to the site's one host name, such as dashboard.example.com.");
    }

    // The name ASP.NET Core itself reads (as configuration key ForwardedHeaders_Enabled).
    if (!string.Equals(_configuration["ForwardedHeaders_Enabled"], "true", StringComparison.OrdinalIgnoreCase))
    {
      _logger.LogWarning(
        "ASPNETCORE_FORWARDEDHEADERS_ENABLED isn't true. Behind a proxy that ends TLS (App Service, a load balancer), "
          + "the app then never sees HTTPS or the visitor's own address: no HSTS header, Secure cookies fail, "
          + "and everyone shares one rate limit. Leave it off only if the app itself is what the internet talks to.");
    }
  }
}
