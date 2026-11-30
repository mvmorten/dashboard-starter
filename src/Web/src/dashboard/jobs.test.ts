// Tests for the background job card's words. Run with `npm test`.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  durationWords,
  intervalWords,
  jobPurpose,
  jobTitle,
  removedWords,
} from "./jobs.ts";

describe("jobTitle", () => {
  test("a known job has a name for people, and a line on what it does", () => {
    assert.equal(jobTitle("DemoSandboxCleanup"), "Demo sandbox cleanup");
    assert.notEqual(jobPurpose("DemoSandboxCleanup"), null);
  });

  test("a job nobody named here shows under its own name", () => {
    assert.equal(jobTitle("NightlyExport"), "NightlyExport");
    assert.equal(jobPurpose("NightlyExport"), null);
    assert.equal(jobTitle("toString"), "toString");
  });
});

describe("removedWords", () => {
  test("counts, with singulars", () => {
    assert.equal(
      removedWords({ tenants: 2, users: 5, rows: 72 }),
      "2 demo tenants, 5 demo users and 72 other rows",
    );
    assert.equal(
      removedWords({ tenants: 1, users: 1, rows: 1 }),
      "1 demo tenant, 1 demo user and 1 other row",
    );
  });

  test("a kind there was none of is left out", () => {
    assert.equal(
      removedWords({ tenants: 1, users: 0, rows: 31 }),
      "1 demo tenant and 31 other rows",
    );
    assert.equal(
      removedWords({ tenants: 0, users: 3, rows: 0 }),
      "3 demo users",
    );
  });

  test("a run with nothing to do says so", () => {
    assert.equal(
      removedWords({ tenants: 0, users: 0, rows: 0 }),
      "Nothing: no sandbox had expired",
    );
  });

  test("no summary", () => {
    assert.equal(removedWords(null), "Not recorded");
  });
});

describe("durationWords", () => {
  test("milliseconds, seconds, minutes", () => {
    assert.equal(durationWords(1000, 1000.4), "Under a millisecond");
    assert.equal(durationWords(1000, 1012.4), "12 ms");
    assert.equal(durationWords(0, 1250), "1.3 seconds");
    assert.equal(durationWords(0, 125_000), "2 minutes 5 seconds");
  });

  test("never negative", () => {
    assert.equal(durationWords(1000, 990), "Under a millisecond");
  });
});

describe("intervalWords", () => {
  test("the largest unit that fits exactly", () => {
    assert.equal(intervalWords(3600), "every hour");
    assert.equal(intervalWords(7200), "every 2 hours");
    assert.equal(intervalWords(900), "every 15 minutes");
    assert.equal(intervalWords(60), "every minute");
    assert.equal(intervalWords(10), "every 10 seconds");
    assert.equal(intervalWords(90), "every 90 seconds");
  });
});
