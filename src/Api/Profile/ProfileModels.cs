using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace DashboardStarter.Api.Profile;

/// <summary>GET /api/profile: the signed-in user's own account, and the tenants they belong to.</summary>
/// <param name="DisplayName">Send it back unchanged as <see cref="UpdateProfileRequest.LoadedDisplayName"/> with a change.</param>
/// <param name="Email">Read only here. Changing it needs an email to the new address to prove it's yours.</param>
/// <param name="IsDemo">A demo sandbox account: it has no password, so the page doesn't offer to change one.</param>
/// <param name="Tenants">Active memberships, by name.</param>
public sealed record ProfileResponse(
  string DisplayName,
  string Email,
  bool IsDemo,
  IReadOnlyList<ProfileTenant> Tenants);

/// <param name="Role">The role's name, for display only. Nothing decides anything by it.</param>
public sealed record ProfileTenant(int Id, string Name, string Role);

/// <summary>Body of PUT /api/profile.</summary>
/// <param name="DisplayName">
/// The new name. Nullable with no [Required], like the password fields, so a blank one gets
/// NameRules' message, the same words the form shows.
/// </param>
/// <param name="LoadedDisplayName">
/// The name as the page loaded it. If it isn't the stored name anymore, someone changed it in
/// the meantime and the answer is 409. This takes the place of a RowVersion (UserProfiles says why).
/// </param>
public sealed record UpdateProfileRequest(
  string? DisplayName,
  [Required(AllowEmptyStrings = true)] string LoadedDisplayName);
