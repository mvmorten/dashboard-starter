// Tests for the dev server's Content-Security-Policy. Run with `npm test`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { devPolicy, productionPolicy } from "./csp.ts";

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split("; ").map((directive) => {
      const [name, ...sources] = directive.split(" ");
      return [name, sources];
    }),
  );
}

describe("the Content-Security-Policy", () => {
  test("production allows nothing inline, nothing evaluated, and no other origin", () => {
    assert.doesNotMatch(
      productionPolicy,
      /unsafe|data:|blob:|https?:|wss?:|\*/,
    );
    assert.equal(
      directives(productionPolicy).get("default-src")?.join(),
      "'none'",
    );
  });

  test("it is the API's policy, word for word", () => {
    const source = readFileSync(
      new URL(
        "../../Api/Hosting/SecurityHeadersMiddleware.cs",
        import.meta.url,
      ),
      "utf8",
    );
    const constant = source.match(
      /ContentSecurityPolicy =\s*((?:\s*\+?\s*"[^"]*")+);/,
    );
    assert.ok(constant, "ContentSecurityPolicy isn't where this test looks.");
    const text = [...constant[1].matchAll(/"([^"]*)"/g)]
      .map((part) => part[1])
      .join("");
    assert.equal(productionPolicy, text);
  });

  test("development only adds to production, directive by directive", () => {
    const production = directives(productionPolicy);
    const dev = directives(devPolicy);
    assert.deepEqual([...dev.keys()], [...production.keys()]);
    for (const [name, sources] of production) {
      assert.deepEqual(dev.get(name)?.slice(0, sources.length), sources);
    }
  });

  test("the dev-only additions are the three Vite needs", () => {
    const dev = directives(devPolicy);
    assert.deepEqual(dev.get("script-src"), ["'self'", "'unsafe-inline'"]);
    assert.deepEqual(dev.get("style-src"), ["'self'", "'unsafe-inline'"]);
    assert.deepEqual(dev.get("connect-src"), ["'self'", "ws://localhost:5173"]);
  });
});
