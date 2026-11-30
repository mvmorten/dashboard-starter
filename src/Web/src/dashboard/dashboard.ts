// Types and calls for the dashboard home: GET /api/dashboard/customers, /activity and /jobs
// (src/Api/Dashboard/DashboardController.cs). Mirrors DashboardModels.cs. The tenant is always
// the session's current one; no tenant id is sent.
//
// Three calls, one per permission: the page asks only for the sections its user may see, and
// each loads and fails on its own.

import { ApiError, apiGet } from "../api";
import type { AuditEntry } from "../audit/audit";
import { customersQueryKey } from "../customers/customers";
import type { DayCount } from "./chart";
import type { Removed } from "./jobs";

export interface DashboardCustomers {
  // Live customers: deleted ones aren't counted.
  total: number;
  // Always the sum of `days`.
  addedLast30Days: number;
  // The zone the days are in: the one asked for, or UTC.
  timeZone: string;
  // 30 days, oldest first, ending today. A day with none is there with 0.
  days: DayCount[];
}

export interface DashboardActivity {
  changesLast7Days: number;
  // ISO 8601, UTC, without a zone marker (format.ts adds it): where those 7 days start.
  since: string;
  // The tenant's oldest audit entry, or null with an empty log. Later than `since` means the
  // count doesn't cover the whole 7 days: the log has nothing from before it existed.
  firstEntryAt: string | null;
  // The newest entries, newest first, as GET /api/audit returns them.
  recent: AuditEntry[];
}

export interface JobStatus {
  name: string;
  intervalSeconds: number;
  // Null if it hasn't run yet.
  lastRun: {
    startedAt: string;
    finishedAt: string;
    // False: the run failed. Why isn't sent: that's in the server's log.
    succeeded: boolean;
    removed: Removed | null;
  } | null;
  // About when the next run is due, or null before the first.
  nextRunDue: string | null;
}

export interface DashboardJobs {
  // Empty when the app runs no background jobs (demo sandboxes are off).
  jobs: JobStatus[];
}

// The reader's own time zone, as the browser names it ("America/Denver"). The chart's days
// are calendar days there.
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

// Under the customers key, so the invalidate after any customer change refreshes it too.
export function dashboardCustomersQueryKey(
  tenantId: number | null,
  timeZone: string,
) {
  return [...customersQueryKey, tenantId, "dashboard", timeZone] as const;
}

export function dashboardActivityQueryKey(tenantId: number | null) {
  return ["audit", tenantId, "dashboard"] as const;
}

// Site-wide, not a tenant's: the same for everyone.
export const dashboardJobsQueryKey = ["dashboard", "jobs"] as const;

// A zone the browser knows and the server doesn't (their lists of zone names aren't always
// the same age) is a 400. The numbers matter more than whose midnight they're cut at, so ask
// again in UTC; the answer says which zone it used, and the page says so too.
export async function fetchDashboardCustomers(
  timeZone: string,
  signal: AbortSignal,
): Promise<DashboardCustomers> {
  const path = "/api/dashboard/customers";
  try {
    return await apiGet<DashboardCustomers>(
      `${path}?${new URLSearchParams({ timeZone }).toString()}`,
      { signal },
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) {
      return apiGet<DashboardCustomers>(path, { signal });
    }

    throw error;
  }
}

export function fetchDashboardActivity(
  signal: AbortSignal,
): Promise<DashboardActivity> {
  return apiGet<DashboardActivity>("/api/dashboard/activity", { signal });
}

export function fetchDashboardJobs(
  signal: AbortSignal,
): Promise<DashboardJobs> {
  return apiGet<DashboardJobs>("/api/dashboard/jobs", { signal });
}
