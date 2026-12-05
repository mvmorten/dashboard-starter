-- tenant.manage: the Settings page (GET and PUT /api/settings/name). Admin only: renaming the
-- tenant changes what every member sees in the tenant switcher and the header. A fork's next
-- tenant-wide setting goes under the same permission.
--
-- Only adds a row, so the code that is running while the deploy migrates ignores it: a
-- permission no policy names is never checked.
INSERT INTO dbo.RolePermissions (RoleId, Permission)
SELECT r.Id, v.Permission
FROM (VALUES
  (N'Admin', 'tenant.manage')
) AS v (RoleName, Permission)
INNER JOIN dbo.Roles AS r ON r.Name = v.RoleName
WHERE NOT EXISTS (
  SELECT 1 FROM dbo.RolePermissions AS rp
  WHERE rp.RoleId = r.Id AND rp.Permission = v.Permission
);
