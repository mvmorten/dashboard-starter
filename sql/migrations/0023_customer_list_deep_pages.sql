-- Two things for the Customers list, both about pages that used to cost more than they looked.
--
-- 1. Sorting by status. There was no index in that order (0015 said so: two values, cheap to
--    sort). So every page sorted by status read the tenant's rows and sorted them: 3,716 page
--    reads for page 1 with 100,000 customers in the tenant. With an index in (Status, Id) order
--    it reads its 25 rows: 78.
--
-- 2. Filtering by status under another sort. The list now finds a page's ids from the sort's
--    index alone, and only then fetches those 25 rows (CustomerStore.ListAsync). For that to
--    hold with a status filter on, the sort's index has to know each row's status, or SQL
--    Server goes back to the table for every row it passes to check it. So the Email, Updated
--    and Created indexes get Status as an included column. (The Name index has had it since
--    0013.) Page 400 by Updated with a status filter: 851 page reads without it, 132 with it.
--
-- All four are filtered to live rows and include DeletedAt, for the reason in 0021 and 0022.
-- The three rebuilt ones keep their names, keys and filters, so code from before this
-- migration is unaffected.
--
-- Not done: a search ("name or email starts with") under a sort other than name still looks
-- rows up to test them, because those indexes don't hold the name and email. Adding both to
-- every index would nearly copy the table three more times.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Customers_TenantId_Status' AND object_id = OBJECT_ID(N'dbo.Customers'))
BEGIN
  CREATE INDEX IX_Customers_TenantId_Status ON dbo.Customers (TenantId, Status, Id)
    INCLUDE (DeletedAt)
    WHERE DeletedAt IS NULL;
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes AS i
  INNER JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
  INNER JOIN sys.columns AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE i.object_id = OBJECT_ID(N'dbo.Customers') AND i.name = N'IX_Customers_TenantId_Email' AND c.name = N'Status')
BEGIN
  CREATE INDEX IX_Customers_TenantId_Email ON dbo.Customers (TenantId, Email)
    INCLUDE (DeletedAt, Status)
    WHERE DeletedAt IS NULL
    WITH (DROP_EXISTING = ON);
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes AS i
  INNER JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
  INNER JOIN sys.columns AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE i.object_id = OBJECT_ID(N'dbo.Customers') AND i.name = N'IX_Customers_TenantId_UpdatedAt' AND c.name = N'Status')
BEGIN
  CREATE INDEX IX_Customers_TenantId_UpdatedAt ON dbo.Customers (TenantId, UpdatedAt, Id)
    INCLUDE (DeletedAt, Status)
    WHERE DeletedAt IS NULL
    WITH (DROP_EXISTING = ON);
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes AS i
  INNER JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
  INNER JOIN sys.columns AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE i.object_id = OBJECT_ID(N'dbo.Customers') AND i.name = N'IX_Customers_TenantId_CreatedAt' AND c.name = N'Status')
BEGIN
  CREATE INDEX IX_Customers_TenantId_CreatedAt ON dbo.Customers (TenantId, CreatedAt, Id)
    INCLUDE (DeletedAt, Status)
    WHERE DeletedAt IS NULL
    WITH (DROP_EXISTING = ON);
END
