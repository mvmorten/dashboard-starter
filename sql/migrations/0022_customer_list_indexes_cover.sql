-- The Customers list's other live-row indexes get the fix 0021 gave IX_Customers_TenantId_CreatedAt:
-- DeletedAt as an included column.
--
-- Each is filtered WHERE DeletedAt IS NULL, and every list query says DeletedAt IS NULL. But
-- SQL Server only treats the index as a full answer to that when the column is in it. Without
-- it, a query that could be answered from the index alone goes back to the table for every
-- row, or gives up on the index and scans the whole table: every tenant's customers. Including
-- the column costs nothing: in these indexes its value is always NULL.
--
-- Measured with 100,000 customers in one tenant (200,000 in the table), page reads:
--   total with a search ("name or email starts with")   2,472 -> 39
--   total with a status filter                          3,538 -> 2,076
--   total with both                                     2,472 -> 2,076
-- The status numbers look closer than they are. 3,538 is the whole table, every tenant's rows,
-- and grows with every tenant added. 2,076 is this tenant's rows in the name index, and stays
-- the same however many other tenants there are.
-- A page of 25 was already fine (about 90 reads) and still is. The plain total was fixed by 0021.
--
-- 0013 and 0015 have run, so they can't be edited: each index is rebuilt in place, with the
-- same name, keys and filter, so code from before this migration is unaffected. The Deleted
-- list's index (0018, WHERE DeletedAt IS NOT NULL) doesn't need it: measured, its count is
-- already answered from the index.
IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes AS i
  INNER JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
  INNER JOIN sys.columns AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE i.object_id = OBJECT_ID(N'dbo.Customers') AND i.name = N'IX_Customers_TenantId_Name' AND c.name = N'DeletedAt')
BEGIN
  CREATE INDEX IX_Customers_TenantId_Name ON dbo.Customers (TenantId, Name, Id)
    INCLUDE (Email, Phone, Status, DeletedAt)
    WHERE DeletedAt IS NULL
    WITH (DROP_EXISTING = ON);
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes AS i
  INNER JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
  INNER JOIN sys.columns AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE i.object_id = OBJECT_ID(N'dbo.Customers') AND i.name = N'IX_Customers_TenantId_Email' AND c.name = N'DeletedAt')
BEGIN
  CREATE INDEX IX_Customers_TenantId_Email ON dbo.Customers (TenantId, Email)
    INCLUDE (DeletedAt)
    WHERE DeletedAt IS NULL
    WITH (DROP_EXISTING = ON);
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes AS i
  INNER JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
  INNER JOIN sys.columns AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE i.object_id = OBJECT_ID(N'dbo.Customers') AND i.name = N'IX_Customers_TenantId_UpdatedAt' AND c.name = N'DeletedAt')
BEGIN
  CREATE INDEX IX_Customers_TenantId_UpdatedAt ON dbo.Customers (TenantId, UpdatedAt, Id)
    INCLUDE (DeletedAt)
    WHERE DeletedAt IS NULL
    WITH (DROP_EXISTING = ON);
END
