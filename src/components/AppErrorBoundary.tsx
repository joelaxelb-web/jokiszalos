import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  reloading: boolean;
}

function isTransientDomMismatchError(error: Error | null | undefined): boolean {
  const msg = String(error?.message || '');
  return (
    error?.name === 'NotFoundError' ||
    /removeChild|insertBefore|replaceChild|not a child of this node|bukanlah anak dari node/i.test(
      msg
    )
  );
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  private domRecoverCount = 0;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      reloading: false,
    };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    if (isTransientDomMismatchError(error)) {
      return {
        hasError: false,
        errorMessage: '',
        reloading: false,
      };
    }
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred while rendering the interface.',
      reloading: false,
    };
  }

  componentDidCatch(error: Error): void {
    if (isTransientDomMismatchError(error)) {
      if (this.domRecoverCount < 3) {
        this.domRecoverCount += 1;
        this.setState({ hasError: false, errorMessage: '', reloading: false });
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-red-500/40 bg-[#0F1623] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
              <div className="space-y-1">
                <h1 className="font-display text-base font-bold text-slate-100">
                  Interface Error
                </h1>
                <p className="text-xs leading-relaxed text-slate-400">
                  {this.state.errorMessage}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={this.state.reloading}
              onClick={() => {
                this.setState({ reloading: true });
                window.setTimeout(() => window.location.reload(), 180);
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-400/50 bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-[#34D399] disabled:opacity-80 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 shrink-0 ${this.state.reloading ? 'animate-spin' : ''}`} />
              <span>{this.state.reloading ? 'Reloading...' : 'Reload Application'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
