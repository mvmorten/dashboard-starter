// Tests for the date helpers. Run with `npm test`.
//
// What's worth testing is the one rule in them: the API's times are UTC without a zone
// marker, and must be read as UTC. The words a date comes out as are the browser's own
// (toLocaleString), in the reader's language and zone, so they aren't pinned here.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { formatUtc, formatUtcDate, utcIso } from "./format.ts";

describe("utcIso", () => {
  test("reads a time without a zone as UTC, not local time", () => {
    assert.equal(utcIso("2026-01-02T03:04:05"), "2026-01-02T03:04:05.000Z");
  });

  test("keeps datetime2's fraction, to the millisecond", () => {
    assert.equal(
      utcIso("2026-01-02T03:04:05.1234567"),
      "2026-01-02T03:04:05.123Z",
    );
  });

  test("leaves a time that already says UTC alone", () => {
    assert.equal(utcIso("2026-01-02T03:04:05Z"), "2026-01-02T03:04:05.000Z");
    assert.equal(utcIso("2026-01-02T03:04:05z"), "2026-01-02T03:04:05.000Z");
  });

  test("respects an offset when there is one", () => {
    assert.equal(
      utcIso("2026-01-02T03:04:05+02:00"),
      "2026-01-02T01:04:05.000Z",
    );
    assert.equal(
      utcIso("2026-01-02T03:04:05-07:00"),
      "2026-01-02T10:04:05.000Z",
    );
  });

  test("a time without seconds isn't mistaken for an offset", () => {
    assert.equal(utcIso("2026-01-02T03:04"), "2026-01-02T03:04:00.000Z");
  });
});

describe("formatUtc and formatUtcDate", () => {
  test("show the same moment with or without the zone marker", () => {
    assert.equal(
      formatUtc("2026-01-02T03:04:05"),
      formatUtc("2026-01-02T03:04:05Z"),
    );
    assert.equal(
      formatUtcDate("2026-01-02T03:04:05"),
      formatUtcDate("2026-01-02T03:04:05Z"),
    );
  });

  test("show it in the reader's zone and language, as the browser would", () => {
    const moment = new Date("2026-01-02T03:04:05Z");
    assert.equal(
      formatUtc("2026-01-02T03:04:05"),
      moment.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
    assert.equal(
      formatUtcDate("2026-01-02T03:04:05"),
      moment.toLocaleDateString(undefined, { dateStyle: "medium" }),
    );
  });
});
