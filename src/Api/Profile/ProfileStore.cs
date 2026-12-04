using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Dapper;
using DashboardStarter.Api.Database;
using DashboardStarter.Db.Users;
using Microsoft.Data.SqlClient;

namespace DashboardStarter.Api.Profile;

/// <summary>
/// The SQL behind the profile page. Users, Tenants, TenantUsers and Roles are global tables (no
/// Row-Level Security), so every query here filters by the signed-in user's id, which comes
/// from the session, never from the browser.
/// </summary>
public sealed class ProfileStore
{
  private readonly SqlConnectionFactory _connectionFactory;

  public ProfileStore(SqlConnectionFactory connectionFactory)
  {
    _connectionFactory = connectionFactory;
  }

  /// <summary>The user's profile, or null if the user is gone.</summary>
  public async Task<ProfileResponse?> GetAsync(int userId, CancellationToken cancellationToken)
  {
    await using SqlConnection connection = await _connectionFactory.OpenAsync(cancellationToken);
    return await GetAsync(connection, null, userId, cancellationToken);
  }

  /// <summary>
  /// Changes the display name and writes its audit entries, all in one transaction (see
  /// <see cref="UserProfiles"/>). Returns what happened, and the profile as it is afterwards.
  /// </summary>
  public async Task<(ProfileRename Rename, ProfileResponse? Profile)> RenameAsync(
    int userId, string loadedName, string newName, CancellationToken cancellationToken)
  {
    // No tenant on this connection: UserProfiles sets each of the user's tenants in turn.
    await using SqlConnection connection = await _connectionFactory.OpenWithoutTenantAsync(cancellationToken);
    await using SqlTransaction transaction = (SqlTransaction)await connection.BeginTransactionAsync(cancellationToken);
    ProfileRename rename = await UserProfiles.RenameAsync(connection, transaction, userId, loadedName, newName, cancellationToken);
    ProfileResponse? profile = await GetAsync(connection, transaction, userId, cancellationToken);
    if (rename.Result == ProfileRenameResult.Renamed)
    {
      await transaction.CommitAsync(cancellationToken);
    }

    return (rename, profile);
  }

  private static async Task<ProfileResponse?> GetAsync(
    SqlConnection connection, SqlTransaction? transaction, int userId, CancellationToken cancellationToken)
  {
    const string userSql = """
      SELECT DisplayName, Email, IsDemo
      FROM dbo.Users
      WHERE Id = @Id;
      """;
    ProfileUserRow? user = await connection.QuerySingleOrDefaultAsync<ProfileUserRow>(new CommandDefinition(
      userSql, new { Id = userId }, transaction, cancellationToken: cancellationToken));
    if (user is null)
    {
      return null;
    }

    const string tenantsSql = """
      SELECT t.Id, t.Name, r.Name AS Role
      FROM dbo.TenantUsers AS tu
      INNER JOIN dbo.Tenants AS t ON t.Id = tu.TenantId
      INNER JOIN dbo.Roles AS r ON r.Id = tu.RoleId
      WHERE tu.UserId = @Id
        AND tu.Status = 'Active'
      ORDER BY t.Name, t.Id;
      """;
    IEnumerable<ProfileTenant> tenants = await connection.QueryAsync<ProfileTenant>(new CommandDefinition(
      tenantsSql, new { Id = userId }, transaction, cancellationToken: cancellationToken));

    return new ProfileResponse(user.DisplayName, user.Email, user.IsDemo, tenants.ToList());
  }

  private sealed record ProfileUserRow(string DisplayName, string Email, bool IsDemo);
}
