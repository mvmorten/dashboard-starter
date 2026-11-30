-- The dashboard home (step 13) counts a tenant's live customers, and how many were added on each
-- of the last 30 days. Both should be answered from IX_Customers_TenantId_CreatedAt (0015)
-- alone: it's filtered to live rows and in CreatedAt order. They weren't.
--
-- A filtered index WHERE DeletedAt IS NULL holds only live rows, but SQL Server doesn't work out
-- that a query saying DeletedAt IS NULL is therefore fully answered by it. Unless DeletedAt is
-- in the index, it goes back to the table for every row to check the column again, and for a
-- count of many rows it gives up on the index and scans the whole table: every tenant's
-- customers, to count one tenant's. Including the column fixes it. It costs nothing: in this
-- index the value is always NULL.
--
-- Measured with 100,000 customers in one tenant (200,000 in the table):
--   live count      3,538 page reads -> 358
--   added per day   70,760 page reads and a spool, 10 seconds of CPU -> 165 page reads, 6 ms
--
-- 0015 has run, so it can't be edited: this rebuilds the index in place with the extra column.
-- Same name, same keys, same filter, so code from before this migration is unaffected.
--
-- The Customers list's other filtered indexes (0013, 0015) have the same gap. A page of the list
-- doesn't notice (it reads 25 rows and looks each up in the table anyway), but the list's total
-- count does. That's left for its own change, with its own measurements.
IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes AS i
  INNER JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
  INNER JOIN sys.columns AS c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
  WHERE i.object_id = OBJECT_ID(N'dbo.Customers')
    AND i.name = N'IX_Customers_TenantId_CreatedAt'
    AND c.name = N'DeletedAt')
BEGIN
  CREATE INDEX IX_Customers_TenantId_CreatedAt ON dbo.Customers (TenantId, CreatedAt, Id)
    INCLUDE (DeletedAt)
    WHERE DeletedAt IS NULL
    WITH (DROP_EXISTING = ON);
END
