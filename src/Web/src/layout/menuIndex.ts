// Which button of a menu a key moves focus to: the arithmetic behind menuKeyboard.ts, as a
// pure function with no imports, so `npm test` can run it (menuIndex.test.ts).
//
// `current` is the focused button's place in the menu, or -1 when focus isn't on one of its
// buttons. Returns the place to move to, or null when the key isn't one of the menu's
// (the browser then does what it would have done).
export function nextMenuIndex(
  key: string,
  current: number,
  count: number,
): number | null {
  if (count < 1) {
    return null;
  }

  switch (key) {
    case "ArrowDown":
      // Past the last one, back to the first. From outside (-1), the first.
      return (current + 1) % count;
    case "ArrowUp":
      // Before the first one, round to the last. From outside, the last.
      return current < 1 ? count - 1 : current - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
