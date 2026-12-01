using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;

namespace DashboardStarter.Api.Hosting;

/// <summary>
/// The response headers that tell a browser what this site's pages may do. On every response,
/// in every environment: pages, files, API answers and errors alike.
/// </summary>
/// <remarks>
/// <para>
/// They're set as the response starts, not on the way in: UnhandledExceptionMiddleware clears
/// the response before it writes a 500, and a header set earlier would go with it.
/// </para>
/// <para>
/// HSTS isn't here: ASP.NET Core's own middleware sends it, in Production only (Program.cs).
/// </para>
/// </remarks>
public sealed class SecurityHeadersMiddleware
{
  /// <summary>
  /// What a page from this site may load and run: only this site's own files. No inline
  /// script or style, no other origin, no plugins, no framing. If an attacker ever gets markup
  /// into a page, the browser still refuses to run a script that didn't come from our files.
  /// </summary>
  /// <remarks>
  /// <para>
  /// default-src 'none' means anything not listed is refused, so a new kind of content (a
  /// font, a web worker, an image from a CDN) is a deliberate line here, not an accident.
  /// </para>
  /// <para>
  /// No hashes or nonces: the page has no inline script (index.html's theme script is the
  /// file /theme.js for this reason), and React sets styles through the DOM, which a policy
  /// allows, never through style attributes in markup.
  /// </para>
  /// <para>
  /// The same text is in src/Web/src/csp.ts, which the Vite dev server sends with its dev-only
  /// additions, so a violation shows while developing rather than after a deploy. CI fails if
  /// the two differ. Change both.
  /// </para>
  /// </remarks>
  public const string ContentSecurityPolicy =
    "default-src 'none'; "
    + "script-src 'self'; "
    + "style-src 'self'; "
    + "img-src 'self'; "
    + "connect-src 'self'; "
    + "base-uri 'none'; "
    + "form-action 'self'; "
    + "frame-ancestors 'none'";

  /// <summary>
  /// Browser features the app doesn't use, switched off for its pages and anything they embed.
  /// A fork that adds, say, a "use my location" button removes that entry.
  /// </summary>
  public const string PermissionsPolicy = "camera=(), geolocation=(), microphone=(), payment=(), usb=()";

  private readonly RequestDelegate _next;

  public SecurityHeadersMiddleware(RequestDelegate next)
  {
    _next = next;
  }

  public Task InvokeAsync(HttpContext context)
  {
    context.Response.OnStarting(() =>
    {
      IHeaderDictionary headers = context.Response.Headers;

      headers.ContentSecurityPolicy = ContentSecurityPolicy;

      // Believe the Content-Type we send. Without it a browser may guess, and guess "script"
      // for something a user uploaded or typed.
      headers.XContentTypeOptions = "nosniff";

      // No other site may show this one in a frame (clickjacking). The policy's
      // frame-ancestors says the same; this is the older header, for older browsers.
      headers.XFrameOptions = "DENY";

      // No page of this app tells another site where the visitor came from. It matters most
      // on the reset page, whose address briefly holds a reset token: a link followed from
      // there must not hand the token to the next site in its Referer header. (index.html
      // has the same rule as a meta tag, for the Vite dev server.)
      headers["Referrer-Policy"] = "no-referrer";

      headers["Permissions-Policy"] = PermissionsPolicy;

      // A window this site opens, or that opened it, on another origin gets no handle to it;
      // and other sites can't load our responses as their own images or scripts.
      headers["Cross-Origin-Opener-Policy"] = "same-origin";
      headers["Cross-Origin-Resource-Policy"] = "same-origin";

      return Task.CompletedTask;
    });

    return _next(context);
  }
}
