import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

// Catches an error thrown while rendering. Without one, React removes the whole page and
// leaves a blank screen with nothing to click. This is the only class component in the app:
// React has no hook for it.
//
// It's for bugs, not for failed requests: those are answers, and each page shows its own
// message and a "Try again" button. So there's one boundary, around everything (main.tsx),
// and its way out is a fresh page load. The link is a plain <a> element for the same
// reason: whatever broke, a full load starts over.
//
// The error goes to the browser's console and nowhere else: the starter has no endpoint that
// collects front-end errors (README, "Errors, logs and health").
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("The page failed to render.", error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }

    return (
      <main className="page-status" role="alert">
        <h1>Something went wrong</h1>
        <p>
          This page hit a bug and couldn&apos;t be shown. Nothing you saved is
          lost.
        </p>
        <p>
          <button type="button" onClick={() => window.location.reload()}>
            Reload the page
          </button>
        </p>
        <p>
          <a href="/">Go to the dashboard</a>
        </p>
      </main>
    );
  }
}
