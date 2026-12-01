namespace DashboardStarter.Api.Hosting;

/// <summary>
/// Limits on what one caller can send, from the <c>RequestLimits</c> configuration section.
/// The limits on anonymous endpoints (sign-in, password reset, "Try the demo") have their own
/// settings next to those features; these are the two that apply to everything.
/// </summary>
public sealed class RequestLimitOptions
{
  public const string SectionName = "RequestLimits";

  /// <summary>
  /// The largest request body the API reads, in bytes. Every body here is a small JSON
  /// document (the largest is a customer with 2,000 characters of notes), so 64 KB is many
  /// times what the app needs. Kestrel's own default is about 30 MB. An endpoint that takes
  /// uploads raises its own limit with <c>[RequestSizeLimit]</c>.
  /// </summary>
  public long MaxBodyBytes { get; set; } = 64 * 1024;

  /// <summary>
  /// Requests one signed-in user may make per window, across every endpoint. Generous: a page
  /// load is a handful of requests, so nobody using the app by hand comes near it. It's there
  /// for a script with a stolen session or a bug in a loop, which would otherwise have the
  /// database to itself.
  /// </summary>
  public int UserPermitLimit { get; set; } = 600;

  public int UserWindowSeconds { get; set; } = 60;
}
