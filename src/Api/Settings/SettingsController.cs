using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using DashboardStarter.Api.Auth;
using DashboardStarter.Db.Authorization;
using DashboardStarter.Db.Names;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace DashboardStarter.Api.Settings;

/// <summary>
/// The Settings page: the current tenant's own settings, with tenant.manage. Always the session's
/// tenant: no tenant id comes from the browser.
/// </summary>
/// <remarks>
/// <para>
/// <b>Adding a setting in a fork:</b> each section of the page has its own pair of actions here,
/// GET and PUT on <c>api/settings/{section}</c>, with its own request and response records
/// (SettingsModels.cs) and its own store method. Copy the name's: the rule checked first (400),
/// the stored value compared under a lock (409 with <c>current</c>), an audit entry for the
/// change, and nothing written when nothing changed. Then add a row for each action in
/// .github/scripts/endpoints.mjs, and a section in src/Web/src/pages/Settings.tsx.
/// </para>
/// <para>
/// A section that needs a different permission gets that permission on its own actions, and
/// the page asks for it only when <c>can()</c> allows. Never answer a section conditionally
/// from another section's endpoint.
/// </para>
/// </remarks>
[ApiController]
[Route("api/settings")]
public sealed class SettingsController : ControllerBase
{
  private readonly SettingsStore _settings;
  private readonly ILogger<SettingsController> _logger;

  public SettingsController(SettingsStore settings, ILogger<SettingsController> logger)
  {
    _settings = settings;
    _logger = logger;
  }

  [HttpGet("name")]
  [Authorize(Policy = Permissions.TenantManage)]
  public async Task<ActionResult<TenantNameResponse>> GetName(CancellationToken cancellationToken)
  {
    TenantNameResponse? name = await _settings.GetNameAsync(CurrentTenantId(), cancellationToken);
    if (name is null)
    {
      return Problem(statusCode: StatusCodes.Status404NotFound, title: "No such tenant");
    }

    return Ok(name);
  }

  /// <summary>
  /// Renames the tenant. 200 with the name; a save that changes nothing is a 200 that writes
  /// nothing. 400 with the field's error. 409 when the name isn't the one the page loaded
  /// anymore, with the name as it is now in <c>current</c>.
  /// </summary>
  [HttpPut("name")]
  [Authorize(Policy = Permissions.TenantManage)]
  public async Task<ActionResult<TenantNameResponse>> UpdateName(UpdateTenantNameRequest request, CancellationToken cancellationToken)
  {
    NameCheck name = NameRules.Check(request.Name);
    if (name.Error is not null)
    {
      return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]>
      {
        [SettingsStore.NameField] = [name.Error],
      })
      {
        Status = StatusCodes.Status400BadRequest,
        Title = "Some fields need another look",
      });
    }

    int tenantId = CurrentTenantId();
    int userId = AuthClaims.GetUserId(User) ?? throw new InvalidOperationException("Signed-in user without a UserId claim.");
    TenantRename rename = await _settings.RenameAsync(tenantId, userId, request.LoadedName, name.Name!, cancellationToken);

    switch (rename.Result)
    {
      case TenantRenameResult.Renamed:
        _logger.LogInformation("User {UserId} renamed tenant {TenantId}.", userId, tenantId);
        return Ok(new TenantNameResponse(rename.Name!));
      case TenantRenameResult.Unchanged:
        return Ok(new TenantNameResponse(rename.Name!));
      case TenantRenameResult.Conflict:
        _logger.LogInformation(
          "Refused a rename of tenant {TenantId} by user {UserId}: the name changed since it was loaded.", tenantId, userId);
        return ConflictWithCurrent(new TenantNameResponse(rename.Name!));
      case TenantRenameResult.NotFound:
        return Problem(statusCode: StatusCodes.Status404NotFound, title: "No such tenant");
      default:
        throw new InvalidOperationException($"Unexpected tenant rename result {rename.Result}.");
    }
  }

  // Another admin of this tenant saved a name first. The page shows the name as it is now,
  // keeps what was typed, and a second save applies it.
  private ObjectResult ConflictWithCurrent(TenantNameResponse current)
  {
    ObjectResult result = Problem(
      statusCode: StatusCodes.Status409Conflict,
      title: "Someone else changed this",
      detail: "The tenant's name changed since you opened this page. Check it, then save again.");
    if (result.Value is ProblemDetails problem)
    {
      problem.Extensions["current"] = current;
    }

    return result;
  }

  // tenant.manage is a permission in a tenant, so a caller who got past it has one.
  private int CurrentTenantId()
  {
    return AuthClaims.GetTenantId(User) ?? throw new InvalidOperationException("Settings endpoint reached without a current tenant.");
  }
}
