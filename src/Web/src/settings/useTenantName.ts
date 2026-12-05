import { useQuery } from "@tanstack/react-query";
import { fetchTenantName, tenantNameQueryKey } from "./settings";

// The current tenant's name, for the Settings page. Asked for only with tenant.manage.
export function useTenantName(tenantId: number | null, enabled: boolean) {
  return useQuery({
    queryKey: tenantNameQueryKey(tenantId),
    queryFn: ({ signal }) => fetchTenantName(signal),
    enabled,
    // A 403 means "not for you", and asking again won't change that.
    retry: false,
  });
}
