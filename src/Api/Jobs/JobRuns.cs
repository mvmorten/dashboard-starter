using System;
using System.Data;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Dapper;
using Microsoft.Data.SqlClient;

namespace DashboardStarter.Api.Jobs;

/// <summary>
/// The record of what background jobs did: one row in dbo.BackgroundJobRuns per run
/// (sql/migrations/0019_background_job_runs.sql). The dashboard home shows each job's last run.
/// </summary>
/// <remarks>
/// <para>
/// <b>Recording your own job</b> is one call at the end of a run, and one in its catch:
/// <code>
/// await JobRuns.RecordAsync(connection, "MyJob", startedAt, new { sent = 12 }, error: null, cancellationToken);
/// </code>
/// <see cref="Demo.SandboxCleanup"/> is the one to copy. A run that didn't do the work (another
/// instance held the lock) records nothing.
/// </para>
/// <para>
/// <b>The summary is counts only.</b> Any signed-in user's dashboard can show numbers from it, in
/// every tenant, so it never holds an id, a name or an email.
/// </para>
/// </remarks>
public static class JobRuns
{
  /// <summary>How many runs of each job are kept. Recording a run deletes the older ones.</summary>
  public const int RunsKept = 100;

  // The same names as the API's JSON, so a summary reads the same in SSMS and in a response.
  private static readonly JsonSerializerOptions SummaryJson = new(JsonSerializerDefaults.Web);

  /// <summary>
  /// Writes one run, finished now, and prunes that job's runs to the newest <see cref="RunsKept"/>.
  /// </summary>
  /// <param name="startedAt">UTC, from the database's clock.</param>
  /// <param name="summary">What the run did, as counts. Serialized to JSON. For a failed run: what it did before failing, or null.</param>
  /// <param name="error">The exception a failed run threw, or null for a run that succeeded.</param>
  public static async Task RecordAsync(
    SqlConnection connection, string jobName, DateTime startedAt, object? summary, Exception? error, CancellationToken cancellationToken)
  {
    const string sql = """
      INSERT INTO dbo.BackgroundJobRuns (JobName, StartedAt, Succeeded, Summary, Error)
      VALUES (@JobName, @StartedAt, @Succeeded, @Summary, @Error);

      DELETE FROM dbo.BackgroundJobRuns
      WHERE JobName = @JobName
        AND Id NOT IN (
          SELECT TOP (@RunsKept) Id
          FROM dbo.BackgroundJobRuns
          WHERE JobName = @JobName
          ORDER BY Id DESC);
      """;

    DynamicParameters parameters = new(new
    {
      JobName = new DbString { Value = jobName, IsAnsi = true, Length = 100 },
      Succeeded = error is null,
      Summary = summary is null ? null : JsonSerializer.Serialize(summary, SummaryJson),
      Error = error is null ? null : Describe(error),
      RunsKept,
    });

    // As datetime2, said out loud: a DateTime parameter goes as the older datetime type by
    // default, which rounds to about 3 ms and could put the start after the finish.
    parameters.Add("StartedAt", startedAt, DbType.DateTime2);
    await connection.ExecuteAsync(new CommandDefinition(sql, parameters, cancellationToken: cancellationToken));
  }

  /// <summary>A job's newest run, or null if it has never run.</summary>
  public static async Task<JobRun?> LastAsync(SqlConnection connection, string jobName, CancellationToken cancellationToken)
  {
    const string sql = """
      SELECT TOP (1) StartedAt, FinishedAt, Succeeded, Summary
      FROM dbo.BackgroundJobRuns
      WHERE JobName = @JobName
      ORDER BY Id DESC;
      """;

    object parameters = new { JobName = new DbString { Value = jobName, IsAnsi = true, Length = 100 } };
    return await connection.QuerySingleOrDefaultAsync<JobRun>(new CommandDefinition(sql, parameters, cancellationToken: cancellationToken));
  }

  /// <summary>Reads a summary back as the type the job wrote it from.</summary>
  public static T? ReadSummary<T>(JobRun run)
    where T : class
  {
    return run.Summary is null ? null : JsonSerializer.Deserialize<T>(run.Summary, SummaryJson);
  }

  /// <summary>
  /// What's stored about a failure: the exception's type, and SQL Server's error number.
  /// "SqlException 547" is enough to look the run up in the log, where the message and the
  /// stack trace are. The message isn't stored: SQL Server's can quote row values (a duplicate
  /// key message prints the key).
  /// </summary>
  private static string Describe(Exception error)
  {
    string type = error.GetType().Name;
    return error is SqlException sqlError ? $"{type} {sqlError.Number}" : type;
  }
}

/// <summary>One row of dbo.BackgroundJobRuns, as the dashboard reads it. The Error column stays in the database.</summary>
/// <param name="Summary">JSON, or null.</param>
public sealed record JobRun(DateTime StartedAt, DateTime FinishedAt, bool Succeeded, string? Summary);
