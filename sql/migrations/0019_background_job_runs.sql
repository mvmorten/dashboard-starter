-- BackgroundJobRuns: what each run of a background job did (step 13). The dashboard home shows
-- the last one. It's in the database, not in memory, because App Service can run several
-- instances of the API and any of them can be restarted: the instance that answers the
-- dashboard request is often not the one that ran the job.
--
--   Id          bigint, like the audit log: one row per run, for as long as the app lives.
--   JobName     which job. Names are constants in code (SandboxCleanup.JobName). No CHECK: a
--               fork adds its own.
--   StartedAt   UTC, from the database's clock, when the run got its lock.
--   FinishedAt  UTC, when the row was written: one INSERT at the end of the run.
--   Succeeded   0 when the run threw.
--   Summary     JSON, counts only: what the run did, in the job's own shape
--               ({"tenants":2,"users":10,"rows":{"dbo.Customers":116}}). Never an id, a name or
--               an email: any signed-in user's dashboard shows numbers from it.
--   Error       for a failed run: the exception's type and, for SQL Server, the error number
--               ("SqlException 547"). Never the message: SQL Server's messages can quote row
--               values. The message and the stack trace are in the log.
--
-- This table is global: it has no TenantId and no foreign key to Users or Tenants, so it isn't
-- in the Row-Level Security policy and the sandbox cleanup has nothing to remove from it. Both
-- checks (rls-checks.sh, SandboxCleanup.CheckCoverageAsync) look for exactly those columns, so
-- neither needs an exception for it. A job that works for one tenant and wants to show that
-- tenant its runs needs a tenant-owned table instead (copy Customers, 0013).
--
-- It doesn't grow without limit: the INSERT that records a run also deletes all but the newest
-- 100 runs of that job (src/Api/Jobs/JobRuns.cs).
IF OBJECT_ID(N'dbo.BackgroundJobRuns', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.BackgroundJobRuns
  (
    Id bigint IDENTITY(1, 1) NOT NULL,
    JobName varchar(100) NOT NULL,
    StartedAt datetime2 NOT NULL,
    FinishedAt datetime2 NOT NULL CONSTRAINT DF_BackgroundJobRuns_FinishedAt DEFAULT SYSUTCDATETIME(),
    Succeeded bit NOT NULL,
    Summary nvarchar(max) NULL,
    Error nvarchar(200) NULL,
    CONSTRAINT PK_BackgroundJobRuns PRIMARY KEY CLUSTERED (Id),
    CONSTRAINT CK_BackgroundJobRuns_Summary CHECK (Summary IS NULL OR ISJSON(Summary) = 1),
    -- An error only on a failed run.
    CONSTRAINT CK_BackgroundJobRuns_Error CHECK (Error IS NULL OR Succeeded = 0)
  );
END
GO

-- One job's runs, newest first: the dashboard reads the first, and pruning keeps the first 100.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_BackgroundJobRuns_JobName_Id' AND object_id = OBJECT_ID(N'dbo.BackgroundJobRuns'))
BEGIN
  CREATE INDEX IX_BackgroundJobRuns_JobName_Id ON dbo.BackgroundJobRuns (JobName, Id DESC);
END
