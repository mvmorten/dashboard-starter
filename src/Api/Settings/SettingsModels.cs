using System.ComponentModel.DataAnnotations;

namespace DashboardStarter.Api.Settings;

/// <summary>GET /api/settings/name: the current tenant's name.</summary>
/// <param name="Name">Send it back unchanged as <see cref="UpdateTenantNameRequest.LoadedName"/> with a change.</param>
public sealed record TenantNameResponse(string Name);

/// <summary>Body of PUT /api/settings/name.</summary>
/// <param name="Name">
/// The new name. Nullable with no [Required], so a blank one gets NameRules' message, the same
/// words the form shows.
/// </param>
/// <param name="LoadedName">
/// The name as the page loaded it. If it isn't the stored name anymore, someone changed it in
/// the meantime and the answer is 409. This takes the place of a RowVersion (SettingsStore says why).
/// </param>
public sealed record UpdateTenantNameRequest(
  string? Name,
  [Required(AllowEmptyStrings = true)] string LoadedName);
