using System.Collections.Generic;
using DashboardStarter.Db.Audit;

namespace DashboardStarter.Api.Demo;

/// <summary>
/// What every demo sandbox is made of: two tenants, the visitor's role in each, the sample
/// members they see on the Members page, each tenant's sample customers, and a little history
/// for the audit log. <see cref="SandboxStore"/> creates one from this.
/// </summary>
/// <remarks>
/// <para>
/// The visitor is an Admin in "Demo" and Read-only in "Other Demo", so switching tenants shows
/// the same person with different permissions: controls in one tenant, none in the other.
/// </para>
/// <para>
/// The sample members are real users of this sandbox only, so the visitor can change their
/// roles and disable them. Users.Email is unique across the whole database, so each sandbox's
/// sample members get their own addresses, on the reserved .invalid domain (RFC 2606), which
/// can't belong to anyone. They have no password, so nobody can sign in as them.
/// </para>
/// <para>
/// Role names appear here because this is a definition, like the migration that creates the
/// roles. Code that decides what someone may do checks permissions only.
/// </para>
/// </remarks>
public static class SandboxDefinition
{
  /// <summary>The reserved domain every sandbox address is on. No real account can have one.</summary>
  public const string EmailDomain = "demo.invalid";

  public const string VisitorName = "Demo Guest";

  public static IReadOnlyList<string> Tenants { get; } = ["Demo", "Other Demo"];

  private const string DeletedCustomerName = "Harbor Light Books (duplicate)";

  public static IReadOnlyList<SandboxMembership> Visitor { get; } =
  [
    new("Demo", "Admin", "Active"),
    new("Other Demo", "Read-only", "Active"),
  ];

  // Sam is an Admin in both, so "Other Demo" has someone who can manage members: the visitor
  // is Read-only there, and every tenant keeps an admin.
  public static IReadOnlyList<SandboxSampleMember> SampleMembers { get; } =
  [
    new("sam.rivera", "Sam Rivera", [new("Demo", "Admin", "Active"), new("Other Demo", "Admin", "Active")]),
    new("priya.shah", "Priya Shah", [new("Demo", "Member", "Active"), new("Other Demo", "Member", "Active")]),
    new("lee.chen", "Lee Chen", [new("Demo", "Read-only", "Active")]),
    new("jordan.blake", "Jordan Blake", [new("Demo", "Member", "Disabled")]),
  ];

  /// <summary>
  /// Sample customers per tenant: more than a page (25) in each, so paging shows, and different
  /// in each (businesses in Demo, people in Other Demo), so switching tenants shows they're
  /// separate. Emails are on the reserved .example domain and phone numbers in the 555-0100 to
  /// 555-0199 range set aside for fiction, so none of them reach anyone.
  /// </summary>
  /// <remarks>
  /// <para>
  /// The last number is how many days before the sandbox each was added. They're spread over
  /// four months, about a third in the last 30 days and unevenly, so the dashboard's "added per
  /// day" chart has a shape and "Added in the last 30 days" isn't simply every customer. A
  /// customer with an edit in <see cref="History"/> was added well before that edit.
  /// </para>
  /// <para>
  /// The last one in Demo starts out deleted (<see cref="History"/>), so the Deleted filter and
  /// Restore have something to show. It counts toward the demo row cap like any deleted row,
  /// and toward nothing on the dashboard. Its own date comes from its Created entry.
  /// </para>
  /// </remarks>
  public static IReadOnlyDictionary<string, IReadOnlyList<SandboxCustomer>> Customers { get; } =
    new Dictionary<string, IReadOnlyList<SandboxCustomer>>
    {
      ["Demo"] =
      [
        new("100% Natural Soap Co.", "hello@naturalsoap.example", "+1 555 0100", "Active", "The % in the name is a good test for search.", 34),
        new("Alder & Finch Bakery", "orders@alderfinch.example", "+1 555 0101", "Active", "Weekly standing order, delivered Tuesdays.", 2),
        new("Bluebird Logistics", "dispatch@bluebird.example", "+1 555 0102", "Active", null, 49),
        new("Brightwater Dental", "frontdesk@brightwater.example", "+1 555 0103", "Active", null, 16),
        new("Cascade Bike Works", "shop@cascadebikes.example", "+1 555 0104", "Active", "Asked about a bulk discount for team kits.", 96),
        new("Cedar Lane Veterinary", "care@cedarlanevet.example", "+1 555 0105", "Active", null, 8),
        new("Copperleaf Studio", "studio@copperleaf.example", null, "Inactive", "Closed for renovation until spring.", 118),
        new("Driftwood Surf Shop", "aloha@driftwood.example", "+1 555 0107", "Active", null, 1),
        new("Ember Coffee Roasters", "beans@ember.example", "+1 555 0108", "Active", null, 56),
        new("Fernhill Garden Center", null, "+1 555 0109", "Active", "Prefers phone calls to email.", 110),
        new("Foxglove Florists", "petals@foxglove.example", "+1 555 0110", "Active", null, 21),
        new("Granite Peak Climbing Gym", "belay@granitepeak.example", "+1 555 0111", "Active", null, 41),
        new("Harbor Light Books", "books@harborlight.example", "+1 555 0112", "Active", null, 63),
        new("Hollow Oak Furniture", "workshop@hollowoak.example", "+1 555 0113", "Inactive", null, 103),
        new("Ironwood Fitness", "team@ironwood.example", "+1 555 0114", "Active", null, 5),
        new("Juniper Health Clinic", "admin@juniperhealth.example", "+1 555 0115", "Active", "Invoices go to the practice manager.", 71),
        new("Kestrel Air Charter", "ops@kestrelair.example", "+1 555 0116", "Active", null, 27),
        new("Lantern Theatre Company", "boxoffice@lantern.example", "+1 555 0117", "Active", null, 38),
        new("Maple Street Hardware", "counter@maplestreet.example", "+1 555 0118", "Active", null, 85),
        new("Meadowlark Farms", "farm@meadowlark.example", null, "Active", null, 13),
        new("Northwind Lumber", "yard@northwind.example", "+1 555 0120", "Active", null, 90),
        new("Orchard Hill Cider", "taproom@orchardhill.example", "+1 555 0121", "Active", null, 45),
        new("Pinecone Daycare", "hello@pinecone.example", "+1 555 0122", "Active", null, 16),
        new("Quarry Stone Masonry", "quotes@quarrystone.example", "+1 555 0123", "Inactive", null, 80),
        new("Redwood Plumbing", "jobs@redwoodplumbing.example", "+1 555 0124", "Active", "Emergency line answers 24/7.", 52),
        new("Riverbend Pharmacy", "rx@riverbend.example", "+1 555 0125", "Active", null, 2),
        new("Saltmarsh Seafood", "catch@saltmarsh.example", "+1 555 0126", "Active", null, 67),
        new("Silver Birch Yoga", "namaste@silverbirch.example", "+1 555 0127", "Active", null, 9),
        new("Thistle & Thorn Tattoo", "ink@thistlethorn.example", "+1 555 0128", "Active", null, 76),
        new("Willow Creek Kennels", "bark@willowcreek.example", "+1 555 0129", "Active", null, 60),
        new(DeletedCustomerName, "books@harborlight.example", null, "Active", "Entered twice by mistake.", 9),
      ],
      ["Other Demo"] =
      [
        new("Ada Okafor", "ada.okafor@mail.example", "+1 555 0130", "Active", null, 33),
        new("Ana Lúcia Ferreira", "analucia@mail.example", "+1 555 0131", "Active", null, 3),
        new("Bruno Silva", "bruno.silva@mail.example", null, "Active", null, 57),
        new("Chen Wei", "chen.wei@mail.example", "+1 555 0133", "Active", "Prefers WeChat for quick questions.", 14),
        new("Dalia Haddad", "dalia@mail.example", "+1 555 0134", "Active", null, 75),
        new("Elias Novak", "elias.novak@mail.example", "+1 555 0135", "Inactive", "Moved abroad.", 116),
        new("Farah Qureshi", "farah.q@mail.example", "+1 555 0136", "Active", null, 7),
        new("Gustavo Reyes", "gustavo@mail.example", "+1 555 0137", "Active", null, 40),
        new("Hana Kobayashi", "hana.k@mail.example", "+1 555 0138", "Active", null, 89),
        new("Ivan Petrov", "ivan.petrov@mail.example", "+1 555 0139", "Active", null, 23),
        new("Jana Horvat", "jana.horvat@mail.example", null, "Active", null, 48),
        new("Kofi Mensah", "kofi@mail.example", "+1 555 0141", "Active", null, 4),
        new("Lina Berg", "lina.berg@mail.example", "+1 555 0142", "Active", null, 101),
        new("Mateo Rossi", "mateo.rossi@mail.example", "+1 555 0143", "Active", null, 66),
        new("Nadia Karim", "nadia.karim@mail.example", "+1 555 0144", "Active", null, 28),
        new("Oskar Lind", "oskar@mail.example", "+1 555 0145", "Inactive", null, 84),
        new("Paula Mendes", "paula.mendes@mail.example", "+1 555 0146", "Active", null, 37),
        new("Quinn O'Brien", "quinn.obrien@mail.example", "+1 555 0147", "Active", "Shares an inbox with Tess Morgan.", 11),
        new("Rosa Jiménez", "rosa.jimenez@mail.example", "+1 555 0148", "Active", null, 61),
        new("Samir Aziz", "samir.aziz@mail.example", "+1 555 0149", "Active", null, 108),
        new("Tess Morgan", "quinn.obrien@mail.example", "+1 555 0150", "Active", "Same address as Quinn O'Brien: customer email isn't unique.", 44),
        new("Uma Patel", "uma.patel@mail.example", "+1 555 0151", "Active", null, 7),
        new("Viktor Hansen", "viktor@mail.example", "+1 555 0152", "Active", null, 95),
        new("Wren Adams", "wren.adams@mail.example", "+1 555 0153", "Active", null, 19),
        new("Ximena Cruz", "ximena.cruz@mail.example", "+1 555 0154", "Active", null, 53),
        new("Yusuf Demir", "yusuf.demir@mail.example", "+1 555 0155", "Active", null, 70),
        new("Zara Ahmed", "zara.ahmed@mail.example", "+1 555 0156", "Active", null, 79),
      ],
    };

  /// <summary>
  /// A little history in Demo, so a new sandbox's audit page and a few customers' History
  /// aren't empty: edits by the sample members that led to the sample data as it is (each
  /// "new" value is the one in <see cref="Customers"/> or <see cref="SampleMembers"/>), and one
  /// customer entered twice and deleted. Everything else has no entries, like real data from
  /// before the audit log existed.
  /// </summary>
  /// <remarks>
  /// The first two are more than 7 days back (168 hours) and the rest inside them, so the
  /// dashboard's "Changes in the last 7 days" is 4 in a new sandbox, from a log that started
  /// before those 7 days did.
  /// </remarks>
  public static IReadOnlyList<SandboxHistoryEntry> History { get; } =
  [
    new("Demo", 200, "priya.shah", AuditLog.Customer, DeletedCustomerName, AuditLog.Created, []),
    new("Demo", 199, "sam.rivera", AuditLog.Customer, DeletedCustomerName, AuditLog.Deleted, []),
    new("Demo", 120, "sam.rivera", AuditLog.Customer, "Copperleaf Studio", AuditLog.Updated,
    [
      new("status", "Active", "Inactive"),
      new("notes", null, "Closed for renovation until spring."),
    ]),
    new("Demo", 72, "priya.shah", AuditLog.Customer, "Cascade Bike Works", AuditLog.Updated,
    [
      new("notes", null, "Asked about a bulk discount for team kits."),
    ]),
    new("Demo", 48, "priya.shah", AuditLog.Customer, "Fernhill Garden Center", AuditLog.Updated,
    [
      new("email", "hello@fernhill.example", null),
      new("notes", null, "Prefers phone calls to email."),
    ]),
    new("Demo", 26, "sam.rivera", AuditLog.Member, "jordan.blake", AuditLog.Updated,
    [
      new("status", "Active", "Disabled"),
    ]),
  ];
}

public sealed record SandboxMembership(string TenantName, string RoleName, string Status);

/// <summary>
/// One audit entry a sandbox starts with. <see cref="SandboxStore"/> writes it and makes the
/// row it's about agree with it (who and when).
/// </summary>
/// <param name="HoursAgo">How long before the sandbox was made it happened. Later than the customer it's about was added (<see cref="SandboxCustomer.CreatedDaysAgo"/>).</param>
/// <param name="ByEmailName">The sample member who did it (<see cref="SandboxSampleMember.EmailName"/>).</param>
/// <param name="EntityType"><see cref="AuditLog.Customer"/> or <see cref="AuditLog.Member"/>.</param>
/// <param name="EntityName">The customer's name, or the sample member's EmailName.</param>
/// <param name="Changes">The changed fields. Leave empty for Created (taken from the customer itself), Deleted and Restored.</param>
public sealed record SandboxHistoryEntry(
  string TenantName,
  int HoursAgo,
  string ByEmailName,
  string EntityType,
  string EntityName,
  string Action,
  IReadOnlyList<SandboxFieldChange> Changes);

public sealed record SandboxFieldChange(string Field, string? Old, string? New);

/// <param name="EmailName">The part of the address before the sandbox's own suffix: sam.rivera-1a2b3c4d5e6f@demo.invalid.</param>
public sealed record SandboxSampleMember(string EmailName, string DisplayName, IReadOnlyList<SandboxMembership> Memberships);

/// <param name="CreatedDaysAgo">How many days before the sandbox was made it was added.</param>
public sealed record SandboxCustomer(string Name, string? Email, string? Phone, string Status, string? Notes, int CreatedDaysAgo);
