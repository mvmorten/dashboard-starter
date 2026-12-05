// The name rule (nameRules.ts) against the shared cases in name-cases.json. CI runs the same
// cases against the API (.github/scripts/rule-cases.mjs), so passing both means the form and
// NameRules.cs agree, message for message.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { checkName } from "./nameRules.ts";

type Part = string | { repeat: string; count: number };
type Value = string | Part[];

interface NameCase {
  case: string;
  name: Value;
  error?: string;
  stored?: Value;
}

const file = JSON.parse(
  readFileSync(new URL("./name-cases.json", import.meta.url), "utf8"),
) as { cases: NameCase[] };

function expand(value: Value): string {
  if (!Array.isArray(value)) {
    return value;
  }

  return value
    .map((part) =>
      typeof part === "string" ? part : part.repeat.repeat(part.count),
    )
    .join("");
}

describe("checkName, against name-cases.json", () => {
  test("the file has cases of both kinds", () => {
    assert.ok(file.cases.some((nameCase) => nameCase.error));
    assert.ok(file.cases.some((nameCase) => nameCase.stored !== undefined));
    for (const nameCase of file.cases) {
      assert.ok(
        (nameCase.error === undefined) !== (nameCase.stored === undefined),
        `"${nameCase.case}" needs error or stored, not both`,
      );
    }
  });

  for (const nameCase of file.cases) {
    test(nameCase.case, () => {
      const result = checkName(expand(nameCase.name));
      if (nameCase.error !== undefined) {
        assert.deepEqual(result, { name: null, error: nameCase.error });
        return;
      }

      assert.deepEqual(result, {
        name: expand(nameCase.stored!),
        error: null,
      });
    });
  }
});
