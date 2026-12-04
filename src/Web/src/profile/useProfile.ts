import { useQuery } from "@tanstack/react-query";
import { fetchProfile, profileQueryKey } from "./profile";

// The signed-in user's profile. Not about a tenant, so switching tenants doesn't change it
// (but the refetch that a switch causes is harmless).
export function useProfile() {
  return useQuery({
    queryKey: profileQueryKey,
    queryFn: ({ signal }) => fetchProfile(signal),
  });
}
