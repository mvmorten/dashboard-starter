import { referenceOf } from "../apiError";

// Under a "The server didn't answer" message: the reference of the request that failed, when
// the server sent one (a 500 does; see apiError.ts). It's the id on that request's log lines,
// so someone reporting the error can say which one. Renders nothing otherwise.
export function ErrorReference({ error }: { error: unknown }) {
  const reference = referenceOf(error);
  if (reference === null) {
    return null;
  }

  return (
    <p className="error-reference">
      Reference: <code>{reference}</code>
    </p>
  );
}
