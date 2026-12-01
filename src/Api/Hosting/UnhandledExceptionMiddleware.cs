using System;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace DashboardStarter.Api.Hosting;

/// <summary>
/// The one place an exception nobody caught ends up. First in the pipeline (Program.cs), so it
/// covers everything after it: authentication, the session check, every controller.
/// </summary>
/// <remarks>
/// <para>
/// A real failure is logged once, with the exception, and answered with a 500 in the API's
/// usual ProblemDetails shape plus a <c>requestId</c> (also in <c>detail</c>, which is the
/// text the front end's forms already show). The body never says what went wrong:
/// exception messages can quote SQL, row values and file paths. The id is how the person who
/// saw the error and the person reading the log find the same lines.
/// </para>
/// <para>
/// A request the client gave up on (closed the tab, navigated away, React Query cancelling a
/// fetch it no longer needs) is not a failure. The cancellation token ends the SQL query,
/// which throws, and that lands here too: it's logged as information, without a stack trace,
/// so the error log stays a list of things someone has to look at.
/// </para>
/// <para>
/// A plain try/catch in a middleware rather than UseExceptionHandler: that one re-runs the
/// request through a second pipeline to produce the answer, which is more to follow than this.
/// </para>
/// </remarks>
public sealed class UnhandledExceptionMiddleware
{
  // Not an official status code: nginx's "client closed request". Nobody receives it (the
  // client is gone); it's there so anything counting responses doesn't count a 200 or a 500.
  public const int ClientClosedRequest = 499;

  private readonly RequestDelegate _next;
  private readonly ILogger<UnhandledExceptionMiddleware> _logger;

  public UnhandledExceptionMiddleware(RequestDelegate next, ILogger<UnhandledExceptionMiddleware> logger)
  {
    _next = next;
    _logger = logger;
  }

  public async Task InvokeAsync(HttpContext context)
  {
    try
    {
      await _next(context);
    }
    catch (Exception exception) when (context.RequestAborted.IsCancellationRequested)
    {
      // Any exception, not only OperationCanceledException: SqlClient reports a cancelled
      // query as a SqlException or an InvalidOperationException, depending on where it was.
      // The endpoint's name, never the path: the path is the caller's own text.
      _logger.LogInformation(
        "The client went away before {Endpoint} finished ({ExceptionType}).",
        EndpointName(context),
        exception.GetType().Name);

      if (!context.Response.HasStarted)
      {
        context.Response.StatusCode = ClientClosedRequest;
      }
    }
    catch (BadHttpRequestException exception) when (!context.Response.HasStarted)
    {
      // The request itself is the problem, and Kestrel says which: most often a body over
      // the size limit (413, Program.cs). That's the caller's mistake, so it gets the status
      // Kestrel chose and one information line, not a 500 and a stack trace.
      _logger.LogInformation("Refused a request to {Endpoint} with status {Status}.", EndpointName(context), exception.StatusCode);
      context.Response.Clear();
      await ProblemResponses.WriteAsync(
        context,
        exception.StatusCode,
        exception.StatusCode == StatusCodes.Status413PayloadTooLarge ? "The request is too large" : "The request couldn't be read");
    }
    catch (Exception exception)
    {
      string requestId = RequestId.Of(context);
      _logger.LogError(exception, "Unhandled exception in {Endpoint}. Request id {RequestId}.", EndpointName(context), requestId);

      if (context.Response.HasStarted)
      {
        // Part of an answer is already on its way, so there's no status left to set. Cut the
        // connection: the client sees a failed request, not half a body that looks complete.
        context.Abort();
        return;
      }

      context.Response.Clear();
      await ProblemResponses.WriteAsync(
        context,
        StatusCodes.Status500InternalServerError,
        "Something went wrong on the server",
        $"It has been logged. If you report it, include this reference: {requestId}",
        requestId);
    }
  }

  private static string EndpointName(HttpContext context)
  {
    return context.GetEndpoint()?.DisplayName ?? "a request with no endpoint";
  }
}
