// The rule for a name someone types for themselves or their organization: a display name on
// the profile page and, later, a tenant's name. A copy of src/Db/Names/NameRules.cs with the
// same messages; the server checks again and has the final word. This copy only means people
// find out sooner. It's never a security boundary.
//
// The two copies are kept in step by name-cases.json: nameRules.test.ts runs every case against
// this file, and .github/scripts/rule-cases.mjs runs the same cases against the API in CI.
// Change the rule in both places and add a case, or CI fails.
//
// No imports, so Node's test runner can load it as it is. That's why the white space list below
// is a third copy (customers/rules.ts and auth/passwordRules.ts have the others).

// nvarchar(200), for Users.DisplayName and Tenants.Name.
export const nameMaxLength = 200;

export interface NameCheck {
  // The name as the API would store it: trimmed. Null when there's an error.
  name: string | null;
  error: string | null;
}

// NameRules.Check.
export function checkName(value: string): NameCheck {
  const trimmed = trimLikeServer(value);
  if (trimmed === "") {
    return { name: null, error: "Enter a name." };
  }

  if (trimmed.length > nameMaxLength) {
    return {
      name: null,
      error: `Use ${nameMaxLength} characters or fewer.`,
    };
  }

  return { name: trimmed, error: null };
}

// Exactly what .NET's string.Trim() removes (char.IsWhiteSpace), which isn't quite what
// JavaScript's trim() removes: .NET trims U+0085 and JavaScript doesn't; JavaScript trims
// U+FEFF and .NET doesn't.
// prettier-ignore
const serverWhiteSpace = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, // tab, the line breaks, space
  0x85, 0xa0, 0x1680, // next line, no-break space, Ogham space mark
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, // en quad to ...
  0x2006, 0x2007, 0x2008, 0x2009, 0x200a, // ... hair space
  0x2028, 0x2029, // line and paragraph separators
  0x202f, 0x205f, 0x3000, // narrow no-break, math and ideographic spaces
]);

function trimLikeServer(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && serverWhiteSpace.has(value.charCodeAt(start))) {
    start++;
  }

  while (end > start && serverWhiteSpace.has(value.charCodeAt(end - 1))) {
    end--;
  }

  return value.slice(start, end);
}
