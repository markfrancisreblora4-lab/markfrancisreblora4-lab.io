import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(message) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        message = `Database ${parsed.operationType || 'operation'} failed (${parsed.path || 'unknown'}): ${parsed.error}`;
      }
    } catch {
      // Plain text error
    }
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0D1117] text-[#F0F6FC] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#161B22] border border-white/10 rounded-lg p-8">
            <p className="font-mono text-xs uppercase tracking-wider text-[#F85149] mb-2">
              Application Recovery
            </p>
            <h1 className="font-editorial text-2xl font-bold text-white mb-3">
              Something interrupted your academic ledger
            </h1>
            <p className="text-sm text-[#8B949E] leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 font-mono text-xs font-bold bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] transition-colors whitespace-nowrap"
            >
              Return to Workspace
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
