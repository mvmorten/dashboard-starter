// Tests for the plain-logic parts of api.ts. Run with `npm test`.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ApiError,
  isAntiforgeryProblem,
  readCookie,
  referenceOf,
} from "./apiError.ts";

describe("ApiError", () => {
  test("carries the status and the body, and is an Error", () => {
    const error = new ApiError(409, { title: "Someone else changed this" });
    assert.ok(error instanceof Error);
    assert.equal(error.name, "ApiError");
    assert.equal(error.status, 409);
    assert.deepEqual(error.body, { title: "Someone else changed this" });
    assert.equal(error.message, "The API answered HTTP 409.");
  });

  test("reads title and detail from a ProblemDetails body", () => {
    const error = new ApiError(404, {
      status: 404,
      title: "No such customer",
      detail: "It may have been deleted.",
    });
    assert.equal(error.title, "No such customer");
    assert.equal(error.detail, "It may have been deleted.");
  });

  test("a field the body doesn't have is null", () => {
    const error = new ApiError(403, { title: "You don't have access to this" });
    assert.equal(error.title, "You don't have access to this");
    assert.equal(error.detail, null);
  });

  test("no body at all (an error page from a proxy) is null, not a crash", () => {
    for (const body of [null, undefined, "", "Bad Gateway", 502, []]) {
      const error = new ApiError(502, body);
      assert.equal(error.title, null);
      assert.equal(error.detail, null);
    }
  });

  test("a title or detail that isn't text is null", () => {
    const error = new ApiError(400, { title: 400, detail: { why: "no" } });
    assert.equal(error.title, null);
    assert.equal(error.detail, null);
  });

  test("a body that isn't ProblemDetails is kept as it is", () => {
    const health = { status: "Unhealthy", database: { reachable: false } };
    const error = new ApiError(503, health);
    assert.equal(error.body, health);
    assert.equal(error.title, null);
  });
});

describe("requestId and referenceOf", () => {
  const id = "58df542b3cc58707bad67e514250818c";

  test("reads the reference from a 500's body", () => {
    const error = new ApiError(500, {
      status: 500,
      title: "Something went wrong on the server",
      requestId: id,
    });
    assert.equal(error.requestId, id);
    assert.equal(referenceOf(error), id);
  });

  test("null when the body has none", () => {
    assert.equal(new ApiError(500, { status: 500 }).requestId, null);
    assert.equal(new ApiError(502, null).requestId, null);
    assert.equal(new ApiError(502, "Bad Gateway").requestId, null);
  });

  test("anything that isn't 32 hex characters isn't a reference", () => {
    for (const requestId of [
      "",
      "abc",
      id.toUpperCase(),
      id + "0",
      `00-${id}-0123456789abcdef-00`,
      "<b>58df542b3cc58707bad67e514250818c</b>",
      12345,
    ]) {
      assert.equal(new ApiError(500, { requestId }).requestId, null);
    }
  });

  test("an error that isn't from the API has no reference", () => {
    assert.equal(referenceOf(new TypeError("Failed to fetch")), null);
    assert.equal(referenceOf(null), null);
    assert.equal(referenceOf(undefined), null);
  });
});

describe("isAntiforgeryProblem", () => {
  test("yes for the answer AntiforgeryFilter gives", () => {
    assert.equal(
      isAntiforgeryProblem({
        status: 400,
        title: "Missing or invalid antiforgery token",
      }),
      true,
    );
  });

  test("no for any other 400, which mustn't be sent again", () => {
    assert.equal(
      isAntiforgeryProblem({
        status: 400,
        title: "Some fields need another look",
        errors: { name: ["Enter a name."] },
      }),
      false,
    );
    assert.equal(isAntiforgeryProblem({ status: 400 }), false);
  });

  test("no for a body that isn't an object", () => {
    for (const body of [
      null,
      undefined,
      "",
      "Missing or invalid antiforgery token",
      400,
    ]) {
      assert.equal(isAntiforgeryProblem(body), false);
    }
  });
});

describe("readCookie", () => {
  const names = ["__Host-ds-xsrf", "ds-xsrf"];

  test("finds the cookie among the others", () => {
    assert.equal(
      readCookie("theme=dark; ds-xsrf=abc123; other=1", names),
      "abc123",
    );
  });

  test("finds it under its deployed name too", () => {
    assert.equal(readCookie("__Host-ds-xsrf=abc123", names), "abc123");
  });

  test("null when it isn't there, or there are no cookies", () => {
    assert.equal(readCookie("theme=dark; other=1", names), null);
    assert.equal(readCookie("", names), null);
  });

  test("the name has to match whole: a longer or shorter one isn't it", () => {
    assert.equal(
      readCookie("ds-xsrf-old=no; xds-xsrf=no; ds-xsr=no", names),
      null,
    );
  });

  test("keeps an = inside the value (base64 padding)", () => {
    assert.equal(readCookie("ds-xsrf=abc==", names), "abc==");
  });

  test("decodes the value", () => {
    assert.equal(readCookie("ds-xsrf=a%2Bb%3D", names), "a+b=");
  });

  test("an empty value is an empty token, not a missing one", () => {
    assert.equal(readCookie("ds-xsrf=", names), "");
  });

  test("skips a piece with no = in it", () => {
    assert.equal(readCookie("ds-xsrf; ds-xsrf=abc", names), "abc");
  });
});
