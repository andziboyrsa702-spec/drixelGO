import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('DrixGO ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-zinc-900 text-white flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#27272A] border border-white/10 rounded-2xl p-8">
            <div className="flex items-center gap-3 text-emerald-700 mb-4">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="font-display text-xl font-bold text-white">
                DrixGO encountered a data error
              </h1>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed mb-4">
              Please reload the session or sign in again to continue.
            </p>
            <pre className="text-xs font-mono bg-[#050A14] border border-white/10 rounded-xl p-3 text-slate-300 overflow-x-auto max-h-40 mb-6">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-700 text-white font-semibold text-sm hover:bg-emerald-800 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Reload DrixGO
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
