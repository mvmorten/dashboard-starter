import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { devPolicy, productionPolicy } from "./src/csp.ts";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // `npm run preview` serves the production build, so it gets the deployed policy as it is.
  // (Without this, preview would inherit the dev server's headers below.)
  preview: {
    headers: {
      "Content-Security-Policy": productionPolicy,
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // The deployed policy plus what only this dev server needs (src/csp.ts), so a page that
    // would break the policy on the live site says so in the console here first.
    headers: {
      "Content-Security-Policy": devPolicy,
    },
    proxy: {
      // The browser only ever talks to this dev server, which forwards /api to the
      // ASP.NET Core API (port set in src/Api/Properties/launchSettings.json).
      // One origin means no CORS, and the auth cookie in step 4 is a plain
      // same-site cookie, just like in production.
      "/api": "http://localhost:5080",
    },
  },
});
