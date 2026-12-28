import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
  /** Fix 14 S14: when this value changes (e.g. the company's data has arrived) a stopped screen is tried again by itself */
  retryWhen?: unknown;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Isolates rendering errors within detail views and modals so a component failure
 * falls back gracefully instead of unmounting the root React tree.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught render failure:', error, info);
  }

  componentDidUpdate(prev: ErrorBoundaryProps): void {
    if (this.state.hasError && prev.retryWhen !== this.props.retryWhen) this.setState({ hasError: false, errorMessage: '' });
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-xl bg-[#0F1D33] border border-rose-500/60 text-[#F4EFE6] max-w-xl mx-auto my-6 shadow-xl space-y-3">
          <div className="flex items-center gap-2.5 text-rose-400">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h3 className="font-bold text-sm">
              {this.props.fallbackTitle || 'This part of the page could not be shown'}
            </h3>
          </div>
          <p className="text-xs text-[#C9C2B4]">Your data is safe. Press Try again. If it keeps happening, send the line below to support.</p>
          <p className="text-xs text-[#A8A299] font-mono break-words bg-[#0A1628] p-2.5 rounded border border-[#1C2D4A]">
            {this.state.errorMessage}
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRecover}
              className="px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] text-xs font-bold flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3860] text-[#F4EFE6] text-xs font-semibold border border-[#26395A]"
            >
              Reload the page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
