using System.Diagnostics;
using Microsoft.AspNetCore.Http;

namespace DashboardStarter.Api.Hosting;

/// <summary>
/// One id per request: the same value in the error a visitor sees and on every log line the
/// request wrote, so "it said reference 4bf9..." finds the lines.
/// </summary>
/// <remarks>
/// It's the W3C trace id: 32 hex characters that ASP.NET Core gives every request (or takes
/// from the caller's <c>traceparent</c> header). The logger adds it to each line as
/// <c>TraceId</c> (Program.cs, ActivityTrackingOptions). Nothing of ours to generate or pass
/// along, and it's the id a tracing tool would show for the same request.
/// </remarks>
public static class RequestId
{
  public static string Of(HttpContext context)
  {
    // Activity.Current is the request's own activity. It's missing only when nothing listens
    // for activities at all (logging switched off entirely); ASP.NET Core's own id stands in.
    return Activity.Current?.TraceId.ToHexString() ?? context.TraceIdentifier;
  }
}
