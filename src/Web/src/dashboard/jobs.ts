// The words on the dashboard's background job card. Pure, with no imports, so `npm test`
// checks them without a browser (jobs.test.ts).

// A job's name for people. The API sends the name it's recorded under
// (dbo.BackgroundJobRuns.JobName); a job a fork added and didn't name here shows under that.
const jobTitles: Record<string, string> = {
  DemoSandboxCleanup: "Demo sandbox cleanup",
};

const jobPurposes: Record<string, string> = {
  DemoSandboxCleanup:
    "Removes demo sandboxes that have expired, for the whole site.",
};

export function jobTitle(name: string): string {
  return Object.hasOwn(jobTitles, name) ? jobTitles[name] : name;
}

export function jobPurpose(name: string): string | null {
  return Object.hasOwn(jobPurposes, name) ? jobPurposes[name] : null;
}

export interface Removed {
  tenants: number;
  users: number;
  rows: number;
}

// "2 demo tenants, 5 demo users and 72 other rows", leaving out a kind there was none of, or
// that there was nothing to remove.
export function removedWords(removed: Removed | null): string {
  if (removed === null) {
    return "Not recorded";
  }

  const parts = [
    removed.tenants > 0 ? count(removed.tenants, "demo tenant") : null,
    removed.users > 0 ? count(removed.users, "demo user") : null,
    removed.rows > 0 ? count(removed.rows, "other row") : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? "Nothing: no sandbox had expired" : listOf(parts);
}

// How long a run took, from its two times in milliseconds.
export function durationWords(startedMs: number, finishedMs: number): string {
  const ms = Math.max(0, finishedMs - startedMs);
  if (ms < 1000) {
    return ms < 1 ? "Under a millisecond" : `${Math.round(ms)} ms`;
  }

  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)} seconds`;
  }

  const minutes = Math.floor(seconds / 60);
  return `${count(minutes, "minute")} ${Math.round(seconds % 60)} seconds`;
}

// "every hour", "every 2 hours", "every 15 minutes", "every 10 seconds"
export function intervalWords(seconds: number): string {
  if (seconds % 3600 === 0) {
    return every(seconds / 3600, "hour");
  }

  if (seconds % 60 === 0) {
    return every(seconds / 60, "minute");
  }

  return every(seconds, "second");
}

function every(number: number, unit: string): string {
  return number === 1 ? `every ${unit}` : `every ${number} ${unit}s`;
}

function count(number: number, thing: string): string {
  return number === 1 ? `1 ${thing}` : `${number} ${thing}s`;
}

function listOf(items: string[]): string {
  if (items.length <= 1) {
    return items.join("");
  }

  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
