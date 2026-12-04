// The logo: a rounded triangle with a chevron and a smaller triangle cut out of it, both
// ending on one flat base. Three plain shapes, like the three tiers of the stack. It is drawn
// in the text color (black in light, white in dark), and the cut-outs show the page behind.
// Decorative: the brand text next to it carries the name. The same drawing is in
// public/favicon.svg, which can't use currentColor, so it sets its own light and dark
// colors. Change both together.
export default function Logo() {
  return (
    <svg
      className="logo"
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fillRule="evenodd"
        d="M13.402 6.02A3 3 0 0 1 18.598 6.02L28.402 23A3 3 0 0 1 25.804 27.5L6.196 27.5A3 3 0 0 1 3.598 23L13.402 6.02ZM15.221 8.47A0.9 0.9 0 0 1 16.779 8.47L24.967 22.65A0.9 0.9 0 0 1 24.187 24L23.494 24A0.9 0.9 0 0 1 22.714 23.55L16.779 13.27A0.9 0.9 0 0 0 15.221 13.27L9.286 23.55A0.9 0.9 0 0 1 8.506 24L7.813 24A0.9 0.9 0 0 1 7.033 22.65L15.221 8.47ZM15.221 16.87A0.9 0.9 0 0 1 16.779 16.87L20.117 22.65A0.9 0.9 0 0 1 19.337 24L12.663 24A0.9 0.9 0 0 1 11.883 22.65L15.221 16.87Z"
      />
    </svg>
  );
}
