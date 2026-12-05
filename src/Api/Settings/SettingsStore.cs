using System;
using System.Threading;
using System.Threading.Tasks;
using Dapper;
using DashboardStarter.Api.Database;
using DashboardStarter.Db.Audit;
using Microsoft.Data.SqlClient;

namespace DashboardStarter.Api.Settings;

/// <summary>
/// The SQL behind the Settings page. Tenants is a global table (no Row-Level Security), so every
/// query here filters by the session's tenant id, which never comes from the browser.
/// </summary>
/// <remarks>
/// <para>
/// <b>Concurrency.</b> The page sends the name it loaded, not the row's RowVersion. A demo
/// tenant's RowVersion changes whenever its sandbox's expiry moves, which is every time the
/// session is checked (SandboxStore.KeepAliveAsync), so a RowVersion check would answer "someone
/// else changed this" to a visitor who just waited a minute. For one field, comparing the field
/// itself is exact. It's the same exception as your own display name (UserProfiles), and
/// CLAUDE.md lists both. A fork's next setting that is a column of its own should use the
/// field the same way, or a RowVersion on a table that changes only when the settings do.
/// </para>
/// <para>
/// The tenant row is locked until the transaction ends, like a membership change does
/// (Memberships), so two saves go one at a time and the second sees the first one's name.
/// </para>
/// </remarks>
public sealed class SettingsStore
{
  /// <summary>The API's name for the field, in audit entries and errors.</summary>
  public const string NameField = "name";

  private readonly SqlConnectionFactory _connectionFactory;

  public SettingsStore(SqlConnectionFactory connectionFactory)
  {
    _connectionFactory = connectionFactory;
  }

  /// <summary>The tenant's name, or null if the tenant is gone.</summary>
  public async Task<TenantNameResponse?> GetNameAsync(int tenantId, CancellationToken cancellationToken)
  {
    const string sql = """
      SELECT Name
      FROM dbo.Tenants
      WHERE Id = @TenantId;
      """;

    await using SqlConnection connection = await _connectionFactory.OpenAsync(cancellationToken);
    string? name = await connection.QuerySingleOrDefaultAsync<string?>(new CommandDefinition(
      sql, new { TenantId = tenantId }, cancellationToken: cancellationToken));
    return name is null ? null : new TenantNameResponse(name);
  }

  /// <summary>
  /// Renames the tenant if its name is still the one the page loaded, and writes one audit entry
  /// (Tenant, Updated, the old and new name), in one transaction.
  /// </summary>
  /// <param name="newName">Already checked by NameRules: trimmed, 1 to 200 characters.</param>
  /// <param name="userId">Who did it: the signed-in user.</param>
  public async Task<TenantRename> RenameAsync(
    int tenantId, int userId, string loadedName, string newName, CancellationToken cancellationToken)
  {
    // The request's own connection: its tenant is the one being renamed, so the audit entry
    // passes Row-Level Security like any other.
    await using SqlConnection connection = await _connectionFactory.OpenAsync(cancellationToken);
    await using SqlTransaction transaction = (SqlTransaction)await connection.BeginTransactionAsync(cancellationToken);

    const string currentSql = """
      SELECT Name
      FROM dbo.Tenants WITH (UPDLOCK, HOLDLOCK)
      WHERE Id = @TenantId;
      """;
    string? current = await connection.QuerySingleOrDefaultAsync<string?>(new CommandDefinition(
      currentSql, new { TenantId = tenantId }, transaction, cancellationToken: cancellationToken));
    if (current is null)
    {
      return new TenantRename(TenantRenameResult.NotFound, null);
    }

    // Already that name: nothing to save, and nothing to audit, UpdatedAt included. Checked
    // before the conflict: if someone else made the same change, there's nothing to disagree about.
    if (string.Equals(current, newName, StringComparison.Ordinal))
    {
      return new TenantRename(TenantRenameResult.Unchanged, current);
    }

    if (!string.Equals(current, loadedName, StringComparison.Ordinal))
    {
      return new TenantRename(TenantRenameResult.Conflict, current);
    }

    const string updateSql = """
      UPDATE dbo.Tenants
      SET Name = @NewName, UpdatedAt = SYSUTCDATETIME(), UpdatedBy = @UserId
      WHERE Id = @TenantId
        AND Name = @LoadedName COLLATE Latin1_General_BIN2;
      """;
    await connection.ExecuteAsync(new CommandDefinition(
      updateSql,
      new { TenantId = tenantId, UserId = userId, NewName = newName, LoadedName = loadedName },
      transaction,
      cancellationToken: cancellationToken));

    // The allow-list: the one field, old and new.
    AuditChanges changes = new AuditChanges().Add(NameField, current, newName);
    await AuditLog.WriteAsync(
      connection, transaction, tenantId, userId, AuditLog.Tenant, tenantId, AuditLog.Updated, changes, cancellationToken);

    await transaction.CommitAsync(cancellationToken);
    return new TenantRename(TenantRenameResult.Renamed, newName);
  }
}

public enum TenantRenameResult
{
  Renamed,
  Unchanged,
  Conflict,
  NotFound,
}

/// <param name="Result">What happened. Only <see cref="TenantRenameResult.Renamed"/> changed anything.</param>
/// <param name="Name">The name now: the new one, or after a conflict the one someone else saved.</param>
public sealed record TenantRename(TenantRenameResult Result, string? Name);
