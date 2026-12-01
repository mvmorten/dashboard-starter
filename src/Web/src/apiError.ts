// The parts of api.ts that are plain logic: what a failed answer is, how to tell the one
// failure api.ts retries, and reading a cookie out of document.cookie's text. A pure module
// with no imports and no browser objects, so `npm test` can run it (apiError.test.ts).
// Everything else imports these from api.ts, which passes them on.

// Any answer that isn't 2xx. `body` is the parsed JSON when the server sent some
// (the health endpoint answers 503 with a useful body, errors are ProblemDetails),
// otherwise null.
export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    super(`The API answered HTTP ${status}.`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }

  // The human-readable `detail` of a ProblemDetails body, if there is one.
  get detail(): string | null {
    return this.problemField("detail");
  }

  // The ProblemDetails `title`: a short, fixed name for the kind of failure.
  get title(): string | null {
    return this.problemField("title");
  }

  private problemField(name: "detail" | "title"): string | null {
    if (this.body && typeof this.body === "object" && name in this.body) {
      const value = (this.body as Record<string, unknown>)[name];
      return typeof value === "string" ? value : null;
    }

    return null;
  }
}

// Is this the body of the 400 that AntiforgeryFilter (src/Api/Auth/AntiforgeryFilter.cs)
// answers with? The title is how api.ts tells it from every other 400, which it must not retry.
export function isAntiforgeryProblem(body: unknown): boolean {
  return (
    !!body &&
    typeof body === "object" &&
    "title" in body &&
    body.title === "Missing or invalid antiforgery token"
  );
}

// The value of the first cookie with one of these names, from document.cookie's text
// ("a=1; b=2"), or null when none of them is there.
export function readCookie(
  cookies: string,
  names: readonly string[],
): string | null {
  for (const cookie of cookies.split("; ")) {
    const separator = cookie.indexOf("=");
    if (separator < 0) {
      continue;
    }

    if (names.includes(cookie.slice(0, separator))) {
      return decodeURIComponent(cookie.slice(separator + 1));
    }
  }

  return null;
}
