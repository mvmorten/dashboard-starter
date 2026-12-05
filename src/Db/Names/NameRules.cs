namespace DashboardStarter.Db.Names;

/// <summary>
/// The rule for a name someone types for themselves or their organization: a person's display
/// name (the profile page) and, later, a tenant's name. Trimmed, required, and no longer than
/// the column, which is nvarchar(200) for both (sql/migrations/0001_tenants.sql, 0002_users.sql).
/// </summary>
/// <remarks>
/// <para>
/// Nothing else: no "letters only", no "first and last name". People's names don't follow
/// rules like that, and an organization's name is whatever it says it is.
/// </para>
/// <para>
/// The forms have a copy, with the same messages, in src/Web/src/forms/nameRules.ts. Change the
/// rule here, change it there, and add a case to src/Web/src/forms/name-cases.json: CI runs every
/// case against both.
/// </para>
/// </remarks>
public static class NameRules
{
  public const int MaxLength = 200;

  /// <summary>The trimmed name, or null and why not.</summary>
  public static NameCheck Check(string? value)
  {
    // string.Trim() removes what char.IsWhiteSpace calls white space. The TypeScript copy
    // trims exactly the same characters (trimLikeServer), which JavaScript's own trim() doesn't.
    string trimmed = value?.Trim() ?? string.Empty;
    if (trimmed.Length == 0)
    {
      return new NameCheck(null, "Enter a name.");
    }

    if (trimmed.Length > MaxLength)
    {
      return new NameCheck(null, $"Use {MaxLength} characters or fewer.");
    }

    return new NameCheck(trimmed, null);
  }
}

/// <param name="Name">The name to store, trimmed. Null when there's an <paramref name="Error"/>.</param>
/// <param name="Error">What's wrong, in the words the form shows. Null when the name is fine.</param>
public sealed record NameCheck(string? Name, string? Error);
