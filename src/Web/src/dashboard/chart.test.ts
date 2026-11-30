// Tests for the bar chart's arithmetic and its sentence. Run with `npm test`.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  axisTicks,
  chartSummary,
  dayToDate,
  labelledDays,
  layoutBars,
  stepDay,
  type DayCount,
} from "./chart.ts";

function days(...added: number[]): DayCount[] {
  return added.map((count, index) => ({
    date: `2026-11-${String(index + 1).padStart(2, "0")}`,
    added: count,
  }));
}

const plain = (day: string) => day;

describe("axisTicks", () => {
  test("whole numbers only, even for one customer", () => {
    assert.deepEqual(axisTicks(1), [0, 1]);
    assert.deepEqual(axisTicks(2), [0, 1, 2]);
    assert.deepEqual(axisTicks(3), [0, 1, 2, 3]);
  });

  test("nothing to show still has an axis", () => {
    assert.deepEqual(axisTicks(0), [0, 1]);
  });

  test("round steps, and the top holds the largest bar", () => {
    assert.deepEqual(axisTicks(5), [0, 2, 4, 6]);
    assert.deepEqual(axisTicks(8), [0, 2, 4, 6, 8]);
    assert.deepEqual(axisTicks(9), [0, 5, 10]);
    assert.deepEqual(axisTicks(39), [0, 10, 20, 30, 40]);
    assert.deepEqual(axisTicks(130), [0, 50, 100, 150]);
    assert.deepEqual(axisTicks(1000), [0, 500, 1000]);
  });

  test("never more than five lines", () => {
    for (let largest = 1; largest <= 5000; largest += 7) {
      const ticks = axisTicks(largest);
      assert.ok(ticks.length <= 5, `${largest}: ${ticks.join(",")}`);
      assert.ok(ticks[ticks.length - 1] >= largest, `${largest}`);
    }
  });
});

describe("layoutBars", () => {
  test("30 days fit a phone: thin bars with a gap between them", () => {
    const bars = layoutBars(new Array<number>(30).fill(1), 2, 300, 100);

    assert.equal(bars.length, 30);
    assert.equal(bars[0].slotWidth, 10);
    assert.equal(bars[0].width, 8);
    assert.equal(bars[0].x, 1);
    assert.equal(bars[29].slotX + bars[29].slotWidth, 300);
  });

  test("a few days on a wide plot: bars stop at 24 wide", () => {
    const bars = layoutBars([1, 2], 2, 300, 100);

    assert.equal(bars[0].width, 24);
    assert.equal(bars[0].x, 63);
  });

  test("height follows the value, from the baseline up", () => {
    const [none, half, full] = layoutBars([0, 1, 2], 2, 90, 100);

    assert.deepEqual([none.height, none.y], [0, 100]);
    assert.deepEqual([half.height, half.y], [50, 50]);
    assert.deepEqual([full.height, full.y], [100, 0]);
  });
});

describe("labelledDays", () => {
  test("every seventh day, and none crowding the last", () => {
    assert.deepEqual(labelledDays(30), [0, 7, 14, 21]);
    assert.deepEqual(labelledDays(7), [0]);
  });
});

describe("dayToDate", () => {
  test("the same calendar day wherever the tests run", () => {
    const date = dayToDate("2026-03-01");

    assert.deepEqual(
      [date.getFullYear(), date.getMonth(), date.getDate()],
      [2026, 2, 1],
    );
  });
});

describe("chartSummary", () => {
  test("nothing added", () => {
    assert.equal(
      chartSummary(days(0, 0, 0), plain),
      "No customers added in the last 3 days.",
    );
  });

  test("one customer, on one day", () => {
    assert.equal(
      chartSummary(days(0, 1, 0), plain),
      "1 customer added in the last 3 days, on 2026-11-02.",
    );
  });

  test("a busiest day stands out", () => {
    assert.equal(
      chartSummary(days(1, 0, 3, 2), plain),
      "6 customers added in the last 4 days, over 3 days. The most in a day: 3, on 2026-11-03.",
    );
  });

  test("no single busiest day", () => {
    assert.equal(
      chartSummary(days(2, 0, 2, 1), plain),
      "5 customers added in the last 4 days, over 3 days. No more than 2 in a day.",
    );
  });
});

describe("stepDay", () => {
  test("arrows step and stop at the ends", () => {
    assert.equal(stepDay(5, 30, "ArrowLeft"), 4);
    assert.equal(stepDay(0, 30, "ArrowLeft"), 0);
    assert.equal(stepDay(29, 30, "ArrowRight"), 29);
    assert.equal(stepDay(5, 30, "Home"), 0);
    assert.equal(stepDay(5, 30, "End"), 29);
    assert.equal(stepDay(5, 30, "a"), 5);
  });
});
