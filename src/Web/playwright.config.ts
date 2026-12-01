import { defineConfig, devices } from "@playwright/test";

// The end-to-end smoke test (e2e/smoke.spec.ts): one happy path through the real app in a real
// browser. Run it from src/Web with `npm run test:e2e`.
//
// It runs against what a developer runs: the Vite dev server, which forwards /api to the API
// in Development, which talks to the SQL Server from docker compose. Not the production build
// (ci.yml's "Production mode" step checks that with curl), and never the live site.
//
// Playwright starts the two servers itself (webServer, below) and stops them afterwards. If
// they're already running, as they usually are while you work, it uses those. The database
// has to be there first: docker compose up, then migrate and seed (README, Getting started).
const ci = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  // One browser, one test at a time: the steps of a path depend on each other, and Chromium
  // is enough to say "the app works end to end". Other engines are a fork's call.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  workers: 1,
  fullyParallel: false,
  // No retries: a test that only passes the second time is a problem to look at, not to hide.
  retries: 0,
  forbidOnly: ci,
  reporter: ci ? [["github"], ["list"]] : "list",
  outputDir: "./test-results",
  use: {
    baseURL: "http://localhost:5173",
    // Kept only when a test fails. CI uploads this folder as an artifact; open a trace with
    // `npx playwright show-trace test-results/<folder>/trace.zip`.
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      // The launch profile sets Development and port 5080. Healthy means the database is
      // reachable and has no pending migrations; with one pending, the API exits and says
      // which command to run.
      command: "dotnet run --project ../Api",
      url: "http://localhost:5080/api/health",
      reuseExistingServer: !ci,
      timeout: 180_000,
      // The API's log goes into CI's log, where it's the only way to see why a run failed.
      // Locally it would bury the test results: if the API won't start, run the command
      // above yourself to see why.
      stdout: ci ? "pipe" : "ignore",
      stderr: "pipe",
      env: {
        // The test starts two sandboxes a run, and "Try the demo" allows 10 an hour from one
        // address. Only applies to an API Playwright starts itself: against one you already
        // have running, the sixth run within an hour gets "Too many demos started from here".
        Demo__SandboxPermitLimit: "1000",
      },
    },
    {
      command: "npm run dev",
      url: "http://localhost:5173",
      reuseExistingServer: !ci,
      timeout: 60_000,
    },
  ],
});
