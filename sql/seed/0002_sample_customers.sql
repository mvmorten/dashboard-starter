-- for-each-tenant
-- Development only. A few sample customers in the two sample tenants, so the Customers list and
-- the dashboard home aren't empty the first time you sign in as admin@example.com.
--
-- Customers is tenant-owned, so this script starts with "for-each-tenant": the runner runs it
-- once per tenant, with that tenant in SESSION_CONTEXT, or Row-Level Security would refuse the
-- inserts. It only adds to Acme Corporation and Globex Industries, and only while the tenant
-- has no customers at all (deleted ones included), so running seed again changes nothing and
-- never adds to data you've made yourself.
--
-- The last number is how many days ago each was added: spread out, some in the last 30 days,
-- so the dashboard's "added per day" chart has a shape. CreatedBy is NULL: no person added them.
-- They have no audit entries, like any row that didn't come through the app, so a tenant's
-- "Recent activity" starts empty until you change something.
DECLARE @TenantId int = CAST(SESSION_CONTEXT(N'TenantId') AS int);
DECLARE @Tenant nvarchar(200) = (
  SELECT Name
  FROM dbo.Tenants
  WHERE Id = @TenantId
    AND IsDemo = 0
    AND Name IN (N'Acme Corporation', N'Globex Industries'));

IF @Tenant IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Customers WHERE TenantId = @TenantId)
BEGIN
  DECLARE @Now datetime2 = SYSUTCDATETIME();

  INSERT INTO dbo.Customers (TenantId, Name, Email, Phone, Status, CreatedAt, UpdatedAt)
  SELECT @TenantId, s.Name, s.Email, s.Phone, s.Status, DATEADD(day, -s.DaysAgo, @Now), DATEADD(day, -s.DaysAgo, @Now)
  FROM (VALUES
    (N'Acme Corporation', N'Birchwood Accounting', N'office@birchwood.example', N'+1 555 0160', 'Active', 88),
    (N'Acme Corporation', N'Clearwater Pools', N'service@clearwater.example', N'+1 555 0161', 'Active', 61),
    (N'Acme Corporation', N'Dunmore Print Shop', N'orders@dunmore.example', NULL, 'Active', 47),
    (N'Acme Corporation', N'Eastgate Motors', N'sales@eastgate.example', N'+1 555 0163', 'Inactive', 39),
    (N'Acme Corporation', N'Fairview Optical', N'hello@fairview.example', N'+1 555 0164', 'Active', 24),
    (N'Acme Corporation', N'Greenfield Nursery', NULL, N'+1 555 0165', 'Active', 18),
    (N'Acme Corporation', N'Highland Roofing', N'jobs@highland.example', N'+1 555 0166', 'Active', 18),
    (N'Acme Corporation', N'Ivy Lane Catering', N'events@ivylane.example', N'+1 555 0167', 'Active', 11),
    (N'Acme Corporation', N'Jasper Street Cycles', N'shop@jasperstreet.example', N'+1 555 0168', 'Active', 6),
    (N'Acme Corporation', N'Kingfisher Travel', N'trips@kingfisher.example', N'+1 555 0169', 'Active', 3),
    (N'Acme Corporation', N'Larkspur Pharmacy', N'rx@larkspur.example', N'+1 555 0170', 'Active', 3),
    (N'Acme Corporation', N'Millbrook Dairy', N'farm@millbrook.example', N'+1 555 0171', 'Active', 1),
    (N'Globex Industries', N'Northgate Freight', N'dispatch@northgate.example', N'+1 555 0180', 'Active', 95),
    (N'Globex Industries', N'Oakridge Machining', N'quotes@oakridge.example', N'+1 555 0181', 'Active', 70),
    (N'Globex Industries', N'Pioneer Castings', N'sales@pioneer.example', NULL, 'Inactive', 52),
    (N'Globex Industries', N'Quayside Chandlery', N'store@quayside.example', N'+1 555 0183', 'Active', 33),
    (N'Globex Industries', N'Ridgeline Solar', N'install@ridgeline.example', N'+1 555 0184', 'Active', 27),
    (N'Globex Industries', N'Stonebridge Tools', N'trade@stonebridge.example', N'+1 555 0185', 'Active', 20),
    (N'Globex Industries', N'Tidewater Marine', NULL, N'+1 555 0186', 'Active', 14),
    (N'Globex Industries', N'Underhill Electric', N'office@underhill.example', N'+1 555 0187', 'Active', 14),
    (N'Globex Industries', N'Vantage Packaging', N'orders@vantage.example', N'+1 555 0188', 'Active', 9),
    (N'Globex Industries', N'Westmark Steel', N'yard@westmark.example', N'+1 555 0189', 'Active', 4)
  ) AS s (Tenant, Name, Email, Phone, Status, DaysAgo)
  WHERE s.Tenant = @Tenant;
END
