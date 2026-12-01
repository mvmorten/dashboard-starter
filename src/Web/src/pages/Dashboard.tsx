import type { ReactNode } from "react";
import { Link } from "react-router";
import { changedBy } from "../audit/audit";
import { summary } from "../audit/changes";
import { EntityLink, When } from "../audit/parts";
import { currentTenant } from "../auth/me";
import { Permissions, useCan } from "../auth/permissions";
import { useMe } from "../auth/useMe";
import { BarChart } from "../dashboard/BarChart";
import {
  browserTimeZone,
  type DashboardActivity,
  type DashboardCustomers,
  type JobStatus,
} from "../dashboard/dashboard";
import {
  durationWords,
  intervalWords,
  jobPurpose,
  jobTitle,
  removedWords,
} from "../dashboard/jobs";
import {
  useDashboardActivity,
  useDashboardCustomers,
  useDashboardJobs,
} from "../dashboard/useDashboard";
import { formatUtc, formatUtcDate, utcIso } from "../format";
import { ErrorReference } from "../layout/ErrorReference";
import { usePageTitle } from "../layout/usePageTitle";

// The dashboard home: a few numbers about the current tenant, one chart, the newest audit
// entries, and what the background job last did. All of it is real data, read when the page
// opens.
//
// Three requests, one per permission (dashboard/useDashboard.ts). The heading and the
// section frames render at once; each section then fills in, or says it couldn't load and
// offers to try again, without touching the others. A section the user may not see isn't
// asked for and isn't drawn. That's a courtesy: the API answers 403 to anyone who asks anyway.
export default function Dashboard() {
  usePageTitle("Dashboard");
  const { data: me } = useMe();
  const can = useCan();
  const seesCustomers = can(Permissions.customersView);
  const seesActivity = can(Permissions.auditView);
  const customers = useDashboardCustomers(seesCustomers);
  const activity = useDashboardActivity(seesActivity);
  const jobs = useDashboardJobs();
  const tenant = me ? currentTenant(me) : null;
  // A tenant with no customers at all (a fresh fork, a new tenant): one panel that says what
  // to do next, in place of cards full of zeros and an empty chart.
  const fresh = seesCustomers && customers.data?.total === 0;
  const nothingRecent = activity.data?.recent.length === 0;

  return (
    <>
      <h1>Dashboard</h1>
      <p className="lead">
        {tenant?.name ?? "This tenant"} at a glance, as of when you opened the
        page.
      </p>

      {fresh && <GetStarted canAdd={can(Permissions.customersEdit)} />}

      {!fresh && (seesCustomers || seesActivity) && (
        <ul className="kpis">
          {seesCustomers && (
            <>
              <Kpi
                label="Customers"
                query={customers}
                value={(data) => data.total}
                note={() => <Link to="/customers">See all customers</Link>}
              />
              <Kpi
                label="Added in the last 30 days"
                query={customers}
                value={(data) => data.addedLast30Days}
                note={() => "The chart below, added up."}
              />
            </>
          )}
          {seesActivity && (
            <Kpi
              label="Changes in the last 7 days"
              query={activity}
              value={(data) => data.changesLast7Days}
              note={(data) => <ActivityNote activity={data} />}
            />
          )}
        </ul>
      )}

      {seesCustomers && !fresh && (
        <Section title="Customers added per day">
          <Loaded query={customers} what="the chart">
            {(data) => (
              <CustomersChart
                customers={data}
                canAdd={can(Permissions.customersEdit)}
              />
            )}
          </Loaded>
        </Section>
      )}

      {seesActivity && !(fresh && nothingRecent) && (
        <Section title="Recent activity">
          <Loaded query={activity} what="recent activity">
            {(data) => <RecentActivity activity={data} />}
          </Loaded>
        </Section>
      )}

      {/* Nothing at all, not even a heading, when the app runs no background jobs (demo
          sandboxes off, a fork's default) or while that isn't known yet. */}
      {jobs.isError && (
        <Section title="Background jobs">
          <Loaded query={jobs} what="the background jobs">
            {() => null}
          </Loaded>
        </Section>
      )}
      {jobs.data && jobs.data.jobs.length > 0 && (
        <Section title="Background jobs">
          {jobs.data.jobs.map((job) => (
            <Job key={job.name} job={job} />
          ))}
        </Section>
      )}
    </>
  );
}

// What the page needs from a TanStack query: the data, whether it failed, and a way to ask again.
interface Query<T> {
  data: T | undefined;
  isError: boolean;
  error: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dashboard-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

// A section's content once its request has answered. Until then "Loading...", and if it
// failed, a plain message and a button, in this section only.
function Loaded<T>({
  query,
  what,
  children,
}: {
  query: Query<T>;
  what: string;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) {
    return <>{children(query.data)}</>;
  }

  if (query.isError) {
    return (
      <div className="dashboard-failed" role="alert">
        <p>
          Couldn&apos;t load {what}. The rest of the page isn&apos;t affected.
        </p>
        <ErrorReference error={query.error} />
        <button
          type="button"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          {query.isFetching ? "Trying..." : "Try again"}
        </button>
      </div>
    );
  }

  return <p role="status">Loading...</p>;
}

// One number with its name. The number waits for its request; the card is there from the
// start, so the page doesn't jump when the numbers arrive.
function Kpi<T>({
  label,
  query,
  value,
  note,
}: {
  label: string;
  query: Query<T>;
  value: (data: T) => number;
  note: (data: T) => ReactNode;
}) {
  return (
    <li className="kpi">
      <h2 className="kpi-label">{label}</h2>
      {query.data !== undefined ? (
        <>
          <p className="kpi-value">{value(query.data).toLocaleString()}</p>
          <p className="kpi-note">{note(query.data)}</p>
        </>
      ) : query.isError ? (
        <>
          <p className="kpi-value kpi-unknown" aria-hidden="true">
            ?
          </p>
          <p className="kpi-note" role="alert">
            Couldn&apos;t load this number.{" "}
            <button
              type="button"
              className="link-button"
              onClick={() => void query.refetch()}
            >
              Try again
            </button>
          </p>
        </>
      ) : (
        <>
          <p className="kpi-value kpi-unknown" aria-hidden="true">
            &nbsp;
          </p>
          <p className="kpi-note" role="status">
            Loading...
          </p>
        </>
      )}
    </li>
  );
}

// Under the changes number: a link to the log, and when the count can't cover the whole week
// because the log is younger than that, since when it has been counting. (There's no
// backfill: the audit log knows nothing from before it existed.)
function ActivityNote({ activity }: { activity: DashboardActivity }) {
  if (activity.firstEntryAt === null) {
    return "No change has been recorded yet.";
  }

  const startsLater = utcIso(activity.firstEntryAt) > utcIso(activity.since);
  return (
    <>
      <Link to="/audit">See the audit log</Link>
      {startsLater && (
        <>
          {" "}
          Recorded since{" "}
          <time dateTime={utcIso(activity.firstEntryAt)}>
            {formatUtcDate(activity.firstEntryAt)}
          </time>
          , when this tenant&apos;s log starts.
        </>
      )}
    </>
  );
}

// The whole page for a tenant with no customers yet: what this page will show, and the one
// thing to do next. Someone who can't add customers is told who can.
function GetStarted({ canAdd }: { canAdd: boolean }) {
  return (
    <div className="dashboard-empty dashboard-start">
      <h2>No customers yet</h2>
      <p>
        Once there are some, this page shows how many you have, how many were
        added each day, and the latest changes to them.
      </p>
      {canAdd ? (
        <p>
          <Link to="/customers/new">Add your first customer</Link>
        </p>
      ) : (
        <p>
          Your role here can look but not add: ask one of this tenant&apos;s
          admins to add the first.
        </p>
      )}
    </div>
  );
}

// The chart, or a sentence when there's nothing to draw. A flat line of zeros says less
// than a sentence does.
function CustomersChart({
  customers,
  canAdd,
}: {
  customers: DashboardCustomers;
  canAdd: boolean;
}) {
  if (customers.addedLast30Days === 0) {
    return (
      <div className="dashboard-empty">
        <p>
          No customers were added in the last 30 days. The{" "}
          {customers.total.toLocaleString()} you have are older than that.
        </p>
        {canAdd && (
          <p>
            <Link to="/customers/new">Add a customer</Link>
          </p>
        )}
      </div>
    );
  }

  return (
    <>
      <BarChart days={customers.days} />
      {/* The days are the reader's own calendar days, unless the server didn't know their
          time zone's name and counted in UTC instead (dashboard.ts). */}
      {customers.timeZone !== browserTimeZone() && (
        <p className="chart-zone">
          Days are counted in {customers.timeZone}, not your own time zone.
        </p>
      )}
    </>
  );
}

// The newest audit entries, in the audit page's own words, each linking where it does there.
// A stacked list at every width: it's a handful of entries, not a grid to sort.
function RecentActivity({ activity }: { activity: DashboardActivity }) {
  if (activity.recent.length === 0) {
    return (
      <div className="dashboard-empty">
        <p>
          Nothing yet. Changes to customers, and to members&apos; roles and
          access, show up here as they&apos;re made.
        </p>
      </div>
    );
  }

  return (
    <>
      <ul className="card-list">
        {activity.recent.map((entry) => (
          <li key={entry.id} className="audit-card">
            <p className="audit-card-what">
              <EntityLink entry={entry} />
            </p>
            <p>{summary(entry.entityType, entry.action, entry.changes)}</p>
            <p className="audit-card-meta">
              {changedBy(entry)}, <When entry={entry} />
            </p>
          </li>
        ))}
      </ul>
      <p className="dashboard-more">
        <Link to="/audit">See all in the audit log</Link>
      </p>
    </>
  );
}

// One background job's last run. Site-wide numbers, the same for everyone who's signed in,
// and counts only. A failed run says so plainly and says no more: what went wrong is in the
// server's log, for the people who run the site, and the API doesn't send it.
function Job({ job }: { job: JobStatus }) {
  const run = job.lastRun;
  const purpose = jobPurpose(job.name);

  return (
    <div className="job">
      <h3>{jobTitle(job.name)}</h3>
      <p className="job-purpose">
        {purpose && `${purpose} `}Runs {intervalWords(job.intervalSeconds)}, and
        when the app starts.
      </p>

      {run === null ? (
        <p className="job-status job-unknown">
          <span className="check-dot" aria-hidden="true" />
          It hasn&apos;t run yet.
        </p>
      ) : (
        <>
          <p
            className={`job-status ${run.succeeded ? "job-ok" : "job-failed"}`}
          >
            <span className="check-dot" aria-hidden="true" />
            {run.succeeded
              ? "The last run succeeded."
              : "The last run failed. The people who run this site can see why in its log."}
          </p>
          <dl className="job-facts">
            <div>
              <dt>Last run</dt>
              <dd>
                <time dateTime={utcIso(run.startedAt)}>
                  {formatUtc(run.startedAt)}
                </time>
              </dd>
            </div>
            <div>
              <dt>Took</dt>
              <dd>
                {durationWords(
                  Date.parse(utcIso(run.startedAt)),
                  Date.parse(utcIso(run.finishedAt)),
                )}
              </dd>
            </div>
            <div>
              <dt>{run.succeeded ? "Removed" : "Removed before it failed"}</dt>
              <dd>{removedWords(run.removed)}</dd>
            </div>
            {job.nextRunDue !== null && (
              <div>
                <dt>Next run</dt>
                <dd>
                  <NextRun due={job.nextRunDue} />
                </dd>
              </div>
            )}
          </dl>
        </>
      )}
    </div>
  );
}

// When the next run is due: the last run's start plus the interval, so "about". If that
// time has passed, the run is due any moment (each instance of the app keeps its own timer).
function NextRun({ due }: { due: string }) {
  const time = <time dateTime={utcIso(due)}>{formatUtc(due)}</time>;
  // Compared with the clock when the page is drawn: it isn't a countdown.
  // eslint-disable-next-line react-hooks/purity
  return Date.parse(utcIso(due)) > Date.now() ? (
    <>About {time}</>
  ) : (
    <>Due now (it was due about {time})</>
  );
}
