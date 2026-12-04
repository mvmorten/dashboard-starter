using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using DashboardStarter.Api.Auth;
using DashboardStarter.Db.Names;
using DashboardStarter.Db.Users;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace DashboardStarter.Api.Profile;

/// <summary>
/// The profile page: your display name (editable), your email (read only) and the tenants you
/// belong to, with your role in each. Always your own account: no user id comes from the
/// browser. Needs only a signed-in user (the fallback policy), with or without a tenant.
/// </summary>
/// <remarks>
/// A name change writes an audit entry in every tenant where you're an active member, so each
/// tenant's admins see it in their own log (<see cref="UserProfiles"/>).
/// </remarks>
[ApiController]
[Route("api/profile")]
public sealed class ProfileController : ControllerBase
{
  private readonly ProfileStore _profiles;
  private readonly ILogger<ProfileController> _logger;

  public ProfileController(ProfileStore profiles, ILogger<ProfileController> logger)
  {
    _profiles = profiles;
    _logger = logger;
  }

  [HttpGet]
  public async Task<ActionResult<ProfileResponse>> Get(CancellationToken cancellationToken)
  {
    ProfileResponse? profile = await _profiles.GetAsync(CurrentUserId(), cancellationToken);
    if (profile is null)
    {
      return Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Not signed in");
    }

    return Ok(profile);
  }

  /// <summary>
  /// Changes your display name. 200 with the profile; a save that changes nothing is a 200 that
  /// writes nothing. 400 with the field's error. 409 when the name isn't the one you loaded
  /// anymore, with the profile as it is now in <c>current</c>.
  /// </summary>
  [HttpPut]
  public async Task<ActionResult<ProfileResponse>> Update(UpdateProfileRequest request, CancellationToken cancellationToken)
  {
    NameCheck name = NameRules.Check(request.DisplayName);
    if (name.Error is not null)
    {
      return ValidationProblem(new ValidationProblemDetails(new Dictionary<string, string[]>
      {
        [UserProfiles.DisplayNameField] = [name.Error],
      })
      {
        Status = StatusCodes.Status400BadRequest,
        Title = "Some fields need another look",
      });
    }

    int userId = CurrentUserId();
    (ProfileRename rename, ProfileResponse? profile) = await _profiles.RenameAsync(
      userId, request.LoadedDisplayName, name.Name!, cancellationToken);

    switch (rename.Result)
    {
      case ProfileRenameResult.Renamed:
        _logger.LogInformation(
          "User {UserId} changed their display name; audit entries in {TenantCount} tenants.", userId, rename.AuditedTenants);
        return Ok(profile);
      case ProfileRenameResult.Unchanged:
        return Ok(profile);
      case ProfileRenameResult.Conflict:
        _logger.LogInformation("Refused a display name change for user {UserId}: it changed since it was loaded.", userId);
        return ConflictWithCurrent(profile!);
      case ProfileRenameResult.NotFound:
        return Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Not signed in");
      default:
        throw new InvalidOperationException($"Unexpected profile rename result {rename.Result}.");
    }
  }

  // Only the same person can change this name (in another tab, on another device), or the Db
  // runner's create-user. Either way the page shows the name as it is now, keeps what was
  // typed, and a second save applies it.
  private ObjectResult ConflictWithCurrent(ProfileResponse current)
  {
    ObjectResult result = Problem(
      statusCode: StatusCodes.Status409Conflict,
      title: "Your name changed somewhere else",
      detail: "It changed since you opened this page, maybe in another tab. Check it, then save again.");
    if (result.Value is ProblemDetails problem)
    {
      problem.Extensions["current"] = current;
    }

    return result;
  }

  // Every action here requires a signed-in user, whose cookie always has the claim.
  private int CurrentUserId()
  {
    return AuthClaims.GetUserId(User) ?? throw new InvalidOperationException("Signed-in user without a UserId claim.");
  }
}
