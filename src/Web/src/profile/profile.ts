// Types and calls for the profile page: GET and PUT /api/profile
// (src/Api/Profile/ProfileController.cs). Mirrors ProfileModels.cs. Always the signed-in
// user's own account: no user id is sent.

import { ApiError, apiGet, apiPut } from "../api";

export interface ProfileTenant {
  id: number;
  name: string;
  // The role's name, for display only: check permissions, never this.
  role: string;
}

export interface Profile {
  displayName: string;
  email: string;
  isDemo: boolean;
  // Active memberships, by name.
  tenants: ProfileTenant[];
}

export const profileQueryKey = ["profile"] as const;

export function fetchProfile(signal: AbortSignal): Promise<Profile> {
  return apiGet<Profile>("/api/profile", { signal });
}

// Saves a new display name. `loaded` is the name the page loaded: if it isn't the stored name
// anymore, the API answers 409 with the profile as it is now (currentProfileOf). That takes
// the place of a rowVersion for this one field (src/Db/Users/UserProfiles.cs says why).
export function saveDisplayName(
  displayName: string,
  loaded: string,
): Promise<Profile> {
  return apiPut<Profile>("/api/profile", {
    displayName,
    loadedDisplayName: loaded,
  });
}

// The profile as it is now, from a 409's `current`. Null for any other failure.
export function currentProfileOf(error: unknown): Profile | null {
  if (!(error instanceof ApiError) || error.status !== 409) {
    return null;
  }

  const current = (error.body as { current?: Profile } | null)?.current;
  return current && typeof current === "object" ? current : null;
}

// The server's message for the name field, from a 400. With the two copies of the rule in
// step, this only happens if they drift apart.
export function displayNameErrorOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 400) {
    return null;
  }

  const errors = (error.body as { errors?: Record<string, unknown> } | null)
    ?.errors;
  const messages = errors?.displayName;
  return Array.isArray(messages) && typeof messages[0] === "string"
    ? messages[0]
    : null;
}
