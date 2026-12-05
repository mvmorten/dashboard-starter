// Types and calls for the Settings page: GET and PUT /api/settings/{section}
// (src/Api/Settings/SettingsController.cs). Mirrors SettingsModels.cs. Always the session's
// current tenant: no tenant id is sent.
//
// One block per section. A fork's new section copies the name's block below: its type, its
// query key, its fetch and save, and the two helpers that read a 409 and a 400.

import { ApiError, apiGet, apiPut } from "../api";

// The tenant's name.

export interface TenantName {
  name: string;
}

// By tenant, so a switch never shows one tenant's name in another's form while it reloads.
export function tenantNameQueryKey(tenantId: number | null) {
  return ["settings", tenantId, "name"] as const;
}

export function fetchTenantName(signal: AbortSignal): Promise<TenantName> {
  return apiGet<TenantName>("/api/settings/name", { signal });
}

// Saves a new name. `loaded` is the name the page loaded: if it isn't the stored name anymore,
// the API answers 409 with the name as it is now (currentTenantNameOf). That takes the place of
// a rowVersion for this one field (src/Api/Settings/SettingsStore.cs says why).
export function saveTenantName(
  name: string,
  loaded: string,
): Promise<TenantName> {
  return apiPut<TenantName>("/api/settings/name", { name, loadedName: loaded });
}

// The name as it is now, from a 409's `current`. Null for any other failure.
export function currentTenantNameOf(error: unknown): TenantName | null {
  return currentOf<TenantName>(error);
}

// The server's message for the name field, from a 400. With the two copies of the rule in
// step, this only happens if they drift apart.
export function tenantNameErrorOf(error: unknown): string | null {
  return fieldErrorOf(error, "name");
}

// Shared by every section.

function currentOf<T>(error: unknown): T | null {
  if (!(error instanceof ApiError) || error.status !== 409) {
    return null;
  }

  const current = (error.body as { current?: T } | null)?.current;
  return current && typeof current === "object" ? current : null;
}

function fieldErrorOf(error: unknown, field: string): string | null {
  if (!(error instanceof ApiError) || error.status !== 400) {
    return null;
  }

  const errors = (error.body as { errors?: Record<string, unknown> } | null)
    ?.errors;
  const messages = errors?.[field];
  return Array.isArray(messages) && typeof messages[0] === "string"
    ? messages[0]
    : null;
}
