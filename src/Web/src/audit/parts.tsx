import { Link } from "react-router";
import { Permissions, useCan } from "../auth/permissions";
import { formatUtc, utcIso } from "../format";
import type { AuditEntry } from "./audit";

// The pieces of an audit entry that every list of entries shows the same way: the audit page
// (pages/Audit.tsx) and the dashboard's recent activity (pages/Dashboard.tsx).

// The full date and time, in the reader's own time zone, as text: nothing to hover.
export function When({ entry }: { entry: AuditEntry }) {
  return (
    <time dateTime={utcIso(entry.occurredAt)}>
      {formatUtc(entry.occurredAt)}
    </time>
  );
}

// The thing the entry is about, as a link to it. A customer links to its page either way: for
// a deleted one, that page shows it as deleted, with its history and Restore (to those who
// may see it). A member links to the Members page, where roles and access are. The tenant links
// to Settings, for those who may change them; for everyone else it's just its name.
export function EntityLink({ entry }: { entry: AuditEntry }) {
  const can = useCan();
  if (entry.entityType === "Tenant") {
    const name = entry.entityName ?? "This tenant";
    return (
      <span className="audit-entity">
        {can(Permissions.tenantManage) ? (
          <Link to="/settings">{name}</Link>
        ) : (
          <span>{name}</span>
        )}
        <span className="audit-kind">Tenant</span>
      </span>
    );
  }

  if (entry.entityType === "Member") {
    return (
      <span className="audit-entity">
        <Link to="/members">{entry.entityName ?? "A former member"}</Link>
        <span className="audit-kind">Member</span>
      </span>
    );
  }

  return (
    <span className="audit-entity">
      <Link to={`/customers/${entry.entityId}`}>
        {entry.entityName ?? `Customer ${entry.entityId}`}
      </Link>
      <span className="audit-kind">
        {entry.entityDeleted ? "Customer, deleted" : "Customer"}
      </span>
    </span>
  );
}
