import { useQuery } from "@tanstack/react-query";
import { useMe } from "../auth/useMe";
import {
  browserTimeZone,
  dashboardActivityQueryKey,
  dashboardCustomersQueryKey,
  dashboardJobsQueryKey,
  fetchDashboardActivity,
  fetchDashboardCustomers,
  fetchDashboardJobs,
} from "./dashboard";

// One hook per section of the dashboard home. Each is its own request, so one that fails
// shows its own error and leaves the rest of the page alone. `enabled` is the caller's
// can(permission): a section the user may not see is never asked for.

// The customer cards and the chart (customers.view).
export function useDashboardCustomers(enabled: boolean) {
  const { data: me } = useMe();
  const timeZone = browserTimeZone();
  return useQuery({
    queryKey: dashboardCustomersQueryKey(me?.currentTenantId ?? null, timeZone),
    queryFn: ({ signal }) => fetchDashboardCustomers(timeZone, signal),
    enabled,
    // A 403 means "not for you", and asking again won't change that.
    retry: false,
  });
}

// Changes in the last 7 days and the newest audit entries (audit.view).
export function useDashboardActivity(enabled: boolean) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: dashboardActivityQueryKey(me?.currentTenantId ?? null),
    queryFn: ({ signal }) => fetchDashboardActivity(signal),
    enabled,
    retry: false,
  });
}

// The background jobs' last runs (anyone signed in).
export function useDashboardJobs() {
  return useQuery({
    queryKey: dashboardJobsQueryKey,
    queryFn: ({ signal }) => fetchDashboardJobs(signal),
    retry: false,
  });
}
