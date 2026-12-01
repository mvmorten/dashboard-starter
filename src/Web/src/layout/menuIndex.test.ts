// Tests for the popover menus' arrow keys. Run with `npm test`.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { nextMenuIndex } from "./menuIndex.ts";

describe("nextMenuIndex", () => {
  test("ArrowDown moves to the next button", () => {
    assert.equal(nextMenuIndex("ArrowDown", 0, 3), 1);
    assert.equal(nextMenuIndex("ArrowDown", 1, 3), 2);
  });

  test("ArrowDown on the last button goes round to the first", () => {
    assert.equal(nextMenuIndex("ArrowDown", 2, 3), 0);
  });

  test("ArrowUp moves to the one before", () => {
    assert.equal(nextMenuIndex("ArrowUp", 2, 3), 1);
    assert.equal(nextMenuIndex("ArrowUp", 1, 3), 0);
  });

  test("ArrowUp on the first button goes round to the last", () => {
    assert.equal(nextMenuIndex("ArrowUp", 0, 3), 2);
  });

  test("Home and End go to the ends, from anywhere", () => {
    for (const current of [-1, 0, 1, 2]) {
      assert.equal(nextMenuIndex("Home", current, 3), 0);
      assert.equal(nextMenuIndex("End", current, 3), 2);
    }
  });

  test("with focus on none of the buttons, down is the first and up is the last", () => {
    assert.equal(nextMenuIndex("ArrowDown", -1, 3), 0);
    assert.equal(nextMenuIndex("ArrowUp", -1, 3), 2);
  });

  test("a menu with one button stays on it", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
      assert.equal(nextMenuIndex(key, 0, 1), 0);
    }
  });

  test("any other key is left to the browser", () => {
    for (const key of ["Tab", "Enter", " ", "Escape", "a", "ArrowLeft"]) {
      assert.equal(nextMenuIndex(key, 1, 3), null);
    }
  });

  test("a menu with no buttons has nowhere to go", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
      assert.equal(nextMenuIndex(key, -1, 0), null);
    }
  });
});
