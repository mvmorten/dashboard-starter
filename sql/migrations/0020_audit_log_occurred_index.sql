-- The dashboard home (step 13) asks the audit log two things by time: how many entries a tenant
-- has from the last 7 days, and when its first entry was made. Neither of 0016's indexes is in
-- time order, so both read the tenant's whole log: measured with 300,000 entries in one tenant,
-- 19,208 page reads on every load of the page. With this index both are seeks: 7 page reads.
--
-- By OccurredAt, not Id, because the question is about time. (Ids go up with time for entries
-- the app writes, but a demo sandbox's sample entries are given earlier times on purpose.)
-- The table only ever gets new rows with the newest times, so the index grows at its end.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AuditLog_TenantId_OccurredAt' AND object_id = OBJECT_ID(N'dbo.AuditLog'))
BEGIN
  CREATE INDEX IX_AuditLog_TenantId_OccurredAt ON dbo.AuditLog (TenantId, OccurredAt);
END
