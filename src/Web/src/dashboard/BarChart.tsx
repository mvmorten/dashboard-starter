import { useEffect, useId, useRef, useState } from "react";
import {
  axisTicks,
  chartSummary,
  customersWord,
  dayToDate,
  labelledDays,
  layoutBars,
  stepDay,
  type DayCount,
} from "./chart";

// The dashboard's one chart: customers added per day, as bars. Drawn by hand in SVG, without
// a chart library: it's one series of rectangles, an axis and a few labels, and the
// arithmetic is in chart.ts, where the tests are. A library would start to earn its place
// with several chart types, stacked or multiple series with a legend, zooming, or animated
// transitions; none of those are here.
//
// It isn't a picture only:
//   - The sentence above it says what it shows (the total, the busiest day).
//   - Pointing at a day, tapping it, or moving with the arrow keys reads that day's number
//     out below the chart, as text. Nothing depends on hover.
//   - "Show as a table" has every day and its number.
// Colors come from the design tokens through dashboard.css, so it follows light and dark.

// Room around the plot for the axis labels, in pixels.
const margin = { top: 8, right: 4, bottom: 24, left: 28 };
const height = 200;

// "Nov 14", in the reader's own language.
function shortDay(day: string): string {
  return dayToDate(day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

// "Saturday, November 14", for the readout and the table.
function longDay(day: string): string {
  return dayToDate(day).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function BarChart({ days }: { days: DayCount[] }) {
  const summaryId = useId();
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  // The day being read out: today until someone picks another.
  const [picked, setPicked] = useState<number | null>(null);
  const selected = Math.min(picked ?? days.length - 1, days.length - 1);

  const ticks = axisTicks(Math.max(...days.map((day) => day.added)));
  const top = ticks[ticks.length - 1];
  const plotWidth = Math.max(0, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const bars = layoutBars(
    days.map((day) => day.added),
    top,
    plotWidth,
    plotHeight,
  );
  const day = days[selected];

  return (
    <figure className="chart">
      <figcaption id={summaryId} className="chart-summary">
        {chartSummary(days, shortDay)}
      </figcaption>

      <div
        ref={frame}
        className="chart-frame"
        role="group"
        tabIndex={0}
        aria-label="Customers added per day, as a bar chart. Use the left and right arrow keys to read each day."
        aria-describedby={summaryId}
        onKeyDown={(event) => {
          const next = stepDay(selected, days.length, event.key);
          if (next !== selected) {
            event.preventDefault();
            setPicked(next);
          }
        }}
      >
        {/* Drawn once the frame's width is known, at one SVG unit per pixel, so the labels
            are the size the CSS says at every width. */}
        {width > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            aria-hidden="true"
          >
            <g transform={`translate(${margin.left} ${margin.top})`}>
              {ticks.map((tick) => {
                const y = plotHeight - (tick / top) * plotHeight;
                return (
                  <g key={tick}>
                    <line
                      className={tick === 0 ? "chart-baseline" : "chart-grid"}
                      x1={0}
                      x2={plotWidth}
                      y1={y}
                      y2={y}
                    />
                    <text
                      className="chart-label"
                      x={-6}
                      y={y}
                      dy="0.32em"
                      textAnchor="end"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {bars.map((bar, index) => (
                <g key={days[index].date}>
                  {index === selected && (
                    <rect
                      className="chart-picked"
                      x={bar.slotX}
                      y={0}
                      width={bar.slotWidth}
                      height={plotHeight}
                    />
                  )}
                  {bar.height > 0 && (
                    <path className="chart-bar" d={barPath(bar)} />
                  )}
                  {/* The whole slot is the target, top to bottom: easier to hit than the
                      bar, and a day with no bar can be picked too. */}
                  <rect
                    className="chart-slot"
                    x={bar.slotX}
                    y={0}
                    width={bar.slotWidth}
                    height={plotHeight}
                    onPointerEnter={() => setPicked(index)}
                    onPointerDown={() => setPicked(index)}
                  />
                </g>
              ))}

              {labelledDays(days.length).map((index) => (
                <text
                  key={days[index].date}
                  className="chart-label"
                  x={bars[index].slotX}
                  y={plotHeight + 16}
                >
                  {shortDay(days[index].date)}
                </text>
              ))}
              <text
                className="chart-label"
                x={plotWidth}
                y={plotHeight + 16}
                textAnchor="end"
              >
                Today
              </text>
            </g>
          </svg>
        )}
      </div>

      <p className="chart-readout" aria-live="polite">
        <span className="chart-readout-day">{longDay(day.date)}</span>
        {": "}
        {day.added === 0 ? "none added" : `${customersWord(day.added)} added`}
      </p>

      <details className="chart-table">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col" className="number">
                Customers added
              </th>
            </tr>
          </thead>
          <tbody>
            {/* Newest first: today is the row most people look for. */}
            {[...days].reverse().map((row) => (
              <tr key={row.date}>
                <th scope="row">{longDay(row.date)}</th>
                <td className="number">{row.added}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

// A bar with its top corners rounded and its foot square on the baseline.
function barPath(bar: {
  x: number;
  y: number;
  width: number;
  height: number;
}): string {
  const radius = Math.min(3, bar.width / 2, bar.height);
  const right = bar.x + bar.width;
  const bottom = bar.y + bar.height;
  return [
    `M${bar.x},${bottom}`,
    `V${bar.y + radius}`,
    `Q${bar.x},${bar.y} ${bar.x + radius},${bar.y}`,
    `H${right - radius}`,
    `Q${right},${bar.y} ${right},${bar.y + radius}`,
    `V${bottom}`,
    "Z",
  ].join(" ");
}

// The width of an element, kept up to date as the page is resized or the phone is turned.
// ResizeObserver is built into every browser this app supports.
function useWidth(element: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const target = element.current;
    if (!target) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);

  return width;
}
