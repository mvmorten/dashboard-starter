using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace DashboardStarter.Api.Dashboard;

/// <summary>
/// The calendar days a chart counts by, in the viewer's time zone: "today and the 29 days
/// before it", each as the stretch of UTC time it covers. The database stores UTC, so the query
/// compares CreatedAt with these, and the column's index still works.
/// </summary>
/// <remarks>
/// <para>
/// <b>Why the viewer's zone.</b> Every other time on the page is shown in it. With UTC days,
/// someone in Denver who adds a customer at 6 pm would see it on tomorrow's bar.
/// </para>
/// <para>
/// <b>Why not SQL's AT TIME ZONE.</b> It takes Windows zone names only, and wrapping the column
/// in it would stop the index on CreatedAt from being used. .NET knows the IANA names browsers
/// send ("America/Denver") on every platform, and daylight saving comes with them: a day here is
/// 23, 24 or 25 hours long, whatever the zone says.
/// </para>
/// </remarks>
public static partial class DayBuckets
{
  /// <summary>
  /// The zone for a name from the browser (Intl.DateTimeFormat().resolvedOptions().timeZone),
  /// or null if there's no such zone. The list it's checked against is the system's time zone
  /// database.
  /// </summary>
  /// <remarks>
  /// The shape is checked first, because on Linux a zone name is a file path under
  /// /usr/share/zoneinfo: letters, digits, "_", "+", "-", and "/" between parts, nothing else.
  /// No dots, so a name can never climb out of that folder.
  /// </remarks>
  public static TimeZoneInfo? FindZone(string name)
  {
    if (name.Length > 64 || !ZoneName().IsMatch(name))
    {
      return null;
    }

    return TimeZoneInfo.TryFindSystemTimeZoneById(name, out TimeZoneInfo? zone) ? zone : null;
  }

  /// <summary>
  /// The last <paramref name="count"/> days in <paramref name="zone"/>, oldest first, ending
  /// with the day <paramref name="utcNow"/> falls on. Each ends where the next starts.
  /// </summary>
  public static IReadOnlyList<DayBucket> Last(int count, DateTime utcNow, TimeZoneInfo zone)
  {
    DateOnly today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(utcNow, zone));
    List<DayBucket> days = new(count);
    for (int index = count - 1; index >= 0; index--)
    {
      DateOnly day = today.AddDays(-index);
      days.Add(new DayBucket(day, StartOf(day, zone), StartOf(day.AddDays(1), zone)));
    }

    return days;
  }

  // The UTC moment a day starts in the zone. Midnight doesn't exist on a day whose clocks go
  // forward at midnight (Santiago, Beirut, Havana): that day starts at the first minute that
  // does. A midnight that happens twice (clocks going back) is taken as standard time.
  private static DateTime StartOf(DateOnly day, TimeZoneInfo zone)
  {
    DateTime local = day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
    while (zone.IsInvalidTime(local))
    {
      local = local.AddMinutes(1);
    }

    return TimeZoneInfo.ConvertTimeToUtc(local, zone);
  }

  // \A and \z, not ^ and $: $ would also accept a name with a line break after it.
  [GeneratedRegex(@"\A[A-Za-z0-9_+\-]+(/[A-Za-z0-9_+\-]+){0,2}\z")]
  private static partial Regex ZoneName();
}

/// <summary>One calendar day in the viewer's zone, and the UTC time it covers: from <paramref name="StartsAt"/> up to, not including, <paramref name="EndsAt"/>.</summary>
public sealed record DayBucket(DateOnly Day, DateTime StartsAt, DateTime EndsAt);
