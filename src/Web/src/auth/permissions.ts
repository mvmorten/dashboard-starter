// The permission names and can() (auth/can.ts), plus the hook that asks about the signed-in
// user. Hiding a button the user can't use is a convenience; the API checks the permission
// again on every request, so nothing here is the security boundary.

import { can, type Permission } from "./can";
import { useMe } from "./useMe";

export { Permissions, can, type Permission } from "./can";

// can() for the signed-in user, in a component: const allowed = useCan();
export function useCan(): (permission: Permission) => boolean {
  const { data: me } = useMe();
  return (permission) => can(me, permission);
}
