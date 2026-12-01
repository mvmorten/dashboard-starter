// The Content-Security-Policy, as the Vite dev server sends it (vite.config.ts).
//
// The deployed app gets its policy from the API (src/Api/Hosting/SecurityHeadersMiddleware.cs,
// which has what each line is for). In development the browser talks to Vite, not the API, so
// without this file a page would run under no policy at all until it was deployed, and
// something the policy forbids (an inline script, an image from another site) would first
// fail on the live site. With it, the browser's console says so while you're still writing it.
//
// `productionPolicy` must be the API's policy, word for word. CI compares the two
// (csp.test.ts reads the C# file; ci.yml checks the header itself) and fails if they differ:
// change both.
//
// A pure module with no imports, so `npm test` and CI can load it with plain Node.

type Directive = readonly [name: string, ...sources: string[]];

const production: readonly Directive[] = [
  ["default-src", "'none'"],
  ["script-src", "'self'"],
  ["style-src", "'self'"],
  ["img-src", "'self'"],
  ["connect-src", "'self'"],
  ["base-uri", "'none'"],
  ["form-action", "'self'"],
  ["frame-ancestors", "'none'"],
];

// What only the dev server needs. None of this reaches a build.
const devOnly: Record<string, readonly string[]> = {
  // Vite's React plugin adds an inline script to index.html (the hot-reload preamble).
  "script-src": ["'unsafe-inline'"],
  // In development Vite puts each CSS file in a <style> element so it can swap one on save.
  // The TanStack Query devtools panel styles itself the same way.
  "style-src": ["'unsafe-inline'"],
  // The hot-reload connection. Browsers disagree on whether 'self' covers ws:, so it's named.
  "connect-src": ["ws://localhost:5173"],
};

function write(directives: readonly Directive[]): string {
  return directives.map((directive) => directive.join(" ")).join("; ");
}

export const productionPolicy = write(production);

export const devPolicy = write(
  production.map(([name, ...sources]): Directive => [
    name,
    ...sources,
    ...(devOnly[name] ?? []),
  ]),
);
