import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-bg px-4">
          <div className="max-w-md rounded-2xl border border-line bg-surface p-8 text-center shadow-soft">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand">BesideMall</p>
            <h1 className="mt-2 text-xl font-bold text-ink">Something went wrong</h1>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              {this.state.errorMessage}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
              >
                Reload Page
              </button>
              <a
                href="/"
                className="rounded-brand border border-line bg-bg px-4 py-2.5 text-xs font-semibold text-ink hover:border-brand"
              >
                Back Home
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
