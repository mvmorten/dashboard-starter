// The front end's copy of the permission names in src/Db/Authorization/Permissions.cs, and the
// one question asked about them. A pure module with no imports, so `npm test` can run it
// (can.test.ts, which also checks this copy against the C# file). The hook for components,
// useCan, is next door in permissions.ts.

export const Permissions = {
  membersView: "members.view",
  membersManage: "members.manage",
  customersView: "customers.view",
  customersEdit: "customers.edit",
  auditView: "audit.view",
  tenantManage: "tenant.manage",
} as const;

export type Permission = (typeof Permissions)[keyof typeof Permissions];

// Does the signed-in user have this permission in the current tenant? `me` is /api/auth/me's
// answer (auth/me.ts): null or undefined while signed out or still loading, which is a no.
export function can(
  me: { permissions: readonly string[] } | null | undefined,
  permission: Permission,
): boolean {
  return me?.permissions.includes(permission) ?? false;
}
