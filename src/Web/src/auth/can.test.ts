// Tests for can() and the front end's copy of the permission names. Run with `npm test`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { Permissions, can } from "./can.ts";

describe("can", () => {
  const member = {
    permissions: ["customers.view", "customers.edit", "members.view"],
  };

  test("yes for a permission the user has", () => {
    assert.equal(can(member, Permissions.customersEdit), true);
    assert.equal(can(member, Permissions.membersView), true);
  });

  test("no for one they don't have", () => {
    assert.equal(can(member, Permissions.membersManage), false);
    assert.equal(can(member, Permissions.auditView), false);
  });

  test("no for everything with no permissions (an account with no tenant)", () => {
    for (const permission of Object.values(Permissions)) {
      assert.equal(can({ permissions: [] }, permission), false);
    }
  });

  test("no while signed out or still loading", () => {
    assert.equal(can(null, Permissions.customersView), false);
    assert.equal(can(undefined, Permissions.customersView), false);
  });

  test("the whole name has to match, not the start of one", () => {
    const viewer = { permissions: ["customers.view"] };
    assert.equal(can(viewer, Permissions.customersEdit), false);
    assert.equal(
      can({ permissions: ["customers"] }, Permissions.customersView),
      false,
    );
  });
});

describe("Permissions", () => {
  // The names live twice: here and in C#. A name only one side knows is a button that never
  // shows, or one that shows and always gets a 403.
  test("are the ones in src/Db/Authorization/Permissions.cs, no more and no fewer", () => {
    const source = readFileSync(
      new URL("../../../Db/Authorization/Permissions.cs", import.meta.url),
      "utf8",
    );
    const inCode = [
      ...source.matchAll(/public const string \w+ = "([a-z.]+)";/g),
    ].map((match) => match[1]);

    assert.ok(inCode.length > 0, "Found no permissions in Permissions.cs.");
    assert.deepEqual(Object.values(Permissions).toSorted(), inCode.toSorted());
  });
});
