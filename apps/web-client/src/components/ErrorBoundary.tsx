import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Phone, RefreshCw, ShieldAlert } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  variant?: 'page' | 'section';
  title?: string;
  resetKey?: string | number;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('SafeRoam UI boundary caught an error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
    } else if ((this.props.variant ?? 'page') === 'page') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const variant = this.props.variant ?? 'page';
    const heading = this.props.title ?? (variant === 'section' ? 'This section could not load' : 'Something went wrong');

    const card = (
      <div
        role="alert"
        className="w-full max-w-md rounded-2xl border border-sr-border-card bg-sr-surface p-8 text-center shadow-sm"
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-sr-emergency-ring bg-sr-emergency-soft text-sr-emergency-soft-ink">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold tracking-tight text-sr-ink">{heading}</h2>
        <p className="mt-2 text-sm text-sr-ink-muted">
          {this.state.errorMessage}
        </p>
        <div className="mt-6 flex flex-col gap-2.5">
          <a
            href="tel:112"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border-2 border-sr-emergency-ring ring-2 ring-inset ring-white dark:ring-0 bg-sr-emergency px-4 py-2.5 text-sm font-bold text-sr-emergency-ink transition-colors hover:bg-sr-emergency-hover"
          >
            <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Call Emergency 112</span>
          </a>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-4 py-2.5 text-sm font-bold text-sr-ink transition-colors hover:bg-sr-inset"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{variant === 'section' ? 'Retry section' : 'Reload workspace'}</span>
          </button>
        </div>
      </div>
    );

    if (variant === 'section') {
      return (
        <div className="flex min-h-[320px] items-center justify-center p-4 text-sr-ink">
          {card}
        </div>
      );
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-sr-canvas p-6 text-sr-ink">
        {card}
      </main>
    );
  }
}
