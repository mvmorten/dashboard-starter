// Applies a saved light or dark choice before the first paint, so there is no flash of the
// wrong theme. index.html loads this in <head> without defer or type="module", so the browser
// runs it before it draws anything. Same logic as readTheme/applyTheme in src/theme.ts: keep
// the two in step.
//
// A file, not an inline script: the Content-Security-Policy allows scripts from this site's
// own files only (src/Api/Hosting/SecurityHeadersMiddleware.cs), and an inline script would
// need a hash in the policy that has to change whenever the script does.
try {
  const theme = localStorage.getItem("theme");
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  }
} catch {
  // Storage is blocked: follow the system.
}
