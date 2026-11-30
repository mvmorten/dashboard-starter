// The arithmetic behind the dashboard's bar chart, and the words that say the same thing as
// the picture. Pure, with no imports, so `npm test` checks it without a browser (chart.test.ts).
// BarChart.tsx draws what this works out.

export interface DayCount {
  // A calendar day, yyyy-mm-dd, in the zone the API counted in.
  date: string;
  added: number;
}

// The top of the y axis and the lines drawn across the chart, for counts of whole things.
// The top is the smallest "round" number (1, 2, 5, 10, 20, 50, ...) times a few steps that
// holds the largest bar, so the labels are numbers a person would pick: 0, 2, 4, not 0, 1.5, 3.
// Never more than four steps, and never a step under 1: you can't add half a customer.
export function axisTicks(largest: number): number[] {
  if (largest <= 0) {
    return [0, 1];
  }

  const step = roundStep(largest / 4);
  const ticks = [];
  for (let value = 0; value < largest + step; value += step) {
    ticks.push(value);
  }

  return ticks;
}

function roundStep(roughly: number): number {
  if (roughly <= 1) {
    return 1;
  }

  const magnitude = 10 ** Math.floor(Math.log10(roughly));
  const leading = roughly / magnitude;
  if (leading <= 1) {
    return magnitude;
  }

  if (leading <= 2) {
    return 2 * magnitude;
  }

  if (leading <= 5) {
    return 5 * magnitude;
  }

  return 10 * magnitude;
}

export interface Bar {
  // Left edge and width of the bar, and of the whole slot it sits in (the slot is what you
  // point at: wider than the bar, and the full height of the plot).
  x: number;
  width: number;
  slotX: number;
  slotWidth: number;
  // Top edge and height. A day with none has height 0: no bar, not a sliver.
  y: number;
  height: number;
}

// Where each bar goes in a plot of the given size. Bars are at most 24 wide with a gap of at
// least 2 between them, so 30 days fit a phone and 7 days on a wide screen don't become slabs.
export function layoutBars(
  values: number[],
  top: number,
  plotWidth: number,
  plotHeight: number,
): Bar[] {
  const slotWidth = plotWidth / Math.max(values.length, 1);
  const width = Math.max(1, Math.min(24, slotWidth - 2));
  return values.map((value, index) => {
    const height = top > 0 ? (value / top) * plotHeight : 0;
    const slotX = index * slotWidth;
    return {
      x: slotX + (slotWidth - width) / 2,
      width,
      slotX,
      slotWidth,
      y: plotHeight - height,
      height,
    };
  });
}

// Which days get a date under them: the first, then every seventh, so the labels never
// collide at phone width. The last day is labelled by the chart as "Today".
export function labelledDays(count: number): number[] {
  const days = [];
  for (let index = 0; index < count - 3; index += 7) {
    days.push(index);
  }

  return days;
}

// A yyyy-mm-dd day as a local Date at noon. Built from its parts: new Date("2026-11-30")
// would be midnight UTC, which is the day before in half the world.
export function dayToDate(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date, 12);
}

export function customersWord(count: number): string {
  return count === 1 ? "1 customer" : `${count} customers`;
}

// The chart in a sentence, for everyone: the total, and the busiest day when one stands out.
// `formatDay` turns yyyy-mm-dd into the reader's own date format (the page passes one in).
export function chartSummary(
  days: DayCount[],
  formatDay: (day: string) => string,
): string {
  const total = days.reduce((sum, day) => sum + day.added, 0);
  if (total === 0) {
    return `No customers added in the last ${days.length} days.`;
  }

  const busiest = days.reduce((most, day) =>
    day.added > most.added ? day : most,
  );
  const daysWithAny = days.filter((day) => day.added > 0).length;
  const start = `${customersWord(total)} added in the last ${days.length} days`;
  if (daysWithAny === 1) {
    return `${start}, on ${formatDay(busiest.date)}.`;
  }

  const tied = days.filter((day) => day.added === busiest.added).length;
  if (tied > 1) {
    return `${start}, over ${daysWithAny} days. No more than ${busiest.added} in a day.`;
  }

  return `${start}, over ${daysWithAny} days. The most in a day: ${busiest.added}, on ${formatDay(busiest.date)}.`;
}

// Moving through the days with the keyboard: the arrow keys step, Home and End jump.
// Returns the same index for any other key.
export function stepDay(index: number, count: number, key: string): number {
  switch (key) {
    case "ArrowLeft":
      return Math.max(0, index - 1);
    case "ArrowRight":
      return Math.min(count - 1, index + 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return index;
  }
}
