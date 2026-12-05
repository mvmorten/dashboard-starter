using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Dapper;
using DashboardStarter.Db.Audit;
using DashboardStarter.Db.Tenants;
using Microsoft.Data.SqlClient;

namespace DashboardStarter.Db.Users;

/// <summary>
/// Changing your own display name (the profile page), with an audit entry in every tenant you're
/// an active member of, so each tenant's admins see it in their own log.
/// </summary>
/// <remarks>
/// <para>
/// <b>Why it's harder than it looks.</b> Users is a global table, but the audit log is per
/// tenant, and Row-Level Security only lets a connection insert entries for the tenant in its
/// SESSION_CONTEXT. A request's connection has its tenant set read-only, so it can't write into
/// a second tenant, and a transaction can't span two connections.
/// </para>
/// <para>
/// So this runs on a connection with no tenant set (SqlConnectionFactory.OpenWithoutTenantAsync
/// in the API), and sets each tenant in turn, the way TenantSession.ForEachTenantAsync does for
/// data migrations. That isn't an exemption: every insert still has to pass the policy's
/// AFTER INSERT check for the tenant set at that moment. The tenants come from TenantUsers, never
/// from the request. It's the one place in the API that changes the tenant on a connection.
/// </para>
/// <para>
/// <b>Concurrency.</b> The caller sends the name it loaded, not the row's RowVersion. Users'
/// RowVersion also changes on every sign-in, wrong password and lockout, and a demo account's
/// whenever its sandbox's expiry moves, so a RowVersion check would answer "someone else
/// changed this" when nobody touched the name. For one field, comparing the field itself is
/// exact. CLAUDE.md lists this as the exception to the RowVersion rule.
/// </para>
/// </remarks>
public static class UserProfiles
{
  /// <summary>The API's name for the field, in audit entries and errors.</summary>
  public const string DisplayNameField = "displayName";

  /// <summary>
  /// Sets the user's display name, in the caller's transaction, if it's still the name they
  /// loaded. Writes one audit entry (Member, Updated, the old and new name) in each tenant
  /// where the user's membership is active. Commit only on <see cref="ProfileRenameResult.Renamed"/>.
  /// </summary>
  /// <param name="connection">A connection with no tenant in SESSION_CONTEXT, or one set without readOnly.</param>
  /// <param name="newName">Already checked by NameRules: trimmed, 1 to 200 characters.</param>
  public static async Task<ProfileRename> RenameAsync(
    SqlConnection connection,
    SqlTransaction transaction,
    int userId,
    string loadedName,
    string newName,
    CancellationToken cancellationToken)
  {
    // Locked until the transaction ends, so two saves of the same profile go one at a time and
    // the second sees the first one's name.
    const string currentSql = """
      SELECT DisplayName
      FROM dbo.Users WITH (UPDLOCK, HOLDLOCK)
      WHERE Id = @Id;
      """;
    string? current = await connection.QuerySingleOrDefaultAsync<string?>(new CommandDefinition(
      currentSql, new { Id = userId }, transaction, cancellationToken: cancellationToken));
    if (current is null)
    {
      return new ProfileRename(ProfileRenameResult.NotFound, null, 0);
    }

    // Already that name: nothing to save, and nothing to audit, UpdatedAt included. Checked
    // before the conflict: if someone else made the same change, there's nothing to disagree about.
    if (string.Equals(current, newName, StringComparison.Ordinal))
    {
      return new ProfileRename(ProfileRenameResult.Unchanged, current, 0);
    }

    if (!string.Equals(current, loadedName, StringComparison.Ordinal))
    {
      return new ProfileRename(ProfileRenameResult.Conflict, current, 0);
    }

    const string updateSql = """
      UPDATE dbo.Users
      SET DisplayName = @NewName, UpdatedAt = SYSUTCDATETIME(), UpdatedBy = @Id
      WHERE Id = @Id
        AND DisplayName = @LoadedName COLLATE Latin1_General_BIN2;
      """;
    await connection.ExecuteAsync(new CommandDefinition(
      updateSql, new { Id = userId, NewName = newName, LoadedName = loadedName }, transaction, cancellationToken: cancellationToken));

    // Active memberships only: a tenant that disabled this user doesn't hear about them anymore.
    const string tenantsSql = """
      SELECT TenantId
      FROM dbo.TenantUsers
      WHERE UserId = @Id
        AND Status = 'Active'
      ORDER BY TenantId;
      """;
    List<int> tenantIds = (await connection.QueryAsync<int>(new CommandDefinition(
      tenantsSql, new { Id = userId }, transaction, cancellationToken: cancellationToken))).ToList();

    // The allow-list: the one field, old and new. In each tenant it's the member who changed,
    // so it reads like the Members page's entries and the Members filter finds it.
    AuditChanges changes = new AuditChanges().Add(DisplayNameField, current, newName);
    foreach (int tenantId in tenantIds)
    {
      await TenantSession.SetAsync(connection, transaction, tenantId, readOnly: false, cancellationToken);
      await AuditLog.WriteAsync(
        connection, transaction, tenantId, userId, AuditLog.Member, userId, AuditLog.Updated, changes, cancellationToken);
    }

    if (tenantIds.Count > 0)
    {
      await TenantSession.ClearAsync(connection, transaction, cancellationToken);
    }

    return new ProfileRename(ProfileRenameResult.Renamed, newName, tenantIds.Count);
  }
}

public enum ProfileRenameResult
{
  Renamed,
  Unchanged,
  Conflict,
  NotFound,
}

/// <param name="Result">What happened. Commit only on <see cref="ProfileRenameResult.Renamed"/>.</param>
/// <param name="DisplayName">The name now: the new one, or after a conflict the one someone else saved.</param>
/// <param name="AuditedTenants">How many tenants got an audit entry.</param>
public sealed record ProfileRename(ProfileRenameResult Result, string? DisplayName, int AuditedTenants);
