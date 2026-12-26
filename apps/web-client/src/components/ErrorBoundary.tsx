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
        className="w-full max-w-md rounded-3xl border border-[#E8E3DC] bg-white p-8 text-center shadow-sm dark:border-[#252A36] dark:bg-[#14171F]"
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF1F2] text-[#D92D4B] dark:bg-[#F04462]/15 dark:text-[#FDA4AF]">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="text-xl font-bold tracking-tight">{heading}</h2>
        <p className="mt-2 text-sm text-[#5C6270] dark:text-[#949BA8]">
          {this.state.errorMessage}
        </p>
        <div className="mt-6 flex flex-col gap-2.5">
          <a
            href="tel:112"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#D92D4B] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#B8203B]"
          >
            <Phone className="h-4 w-4" />
            <span>Call Emergency 112</span>
          </a>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#E4DFD7] bg-white px-4 py-2.5 text-sm font-semibold text-[#111318] transition-colors hover:bg-[#F3F0EC] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#F5F3EF]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>{variant === 'section' ? 'Retry section' : 'Reload workspace'}</span>
          </button>
        </div>
      </div>
    );

    if (variant === 'section') {
      return (
        <div className="flex min-h-[320px] items-center justify-center p-4 text-[#111318] dark:text-[#F5F3EF]">
          {card}
        </div>
      );
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#FAF9F7] p-6 text-[#111318] dark:bg-[#0D0F14] dark:text-[#F5F3EF]">
        {card}
      </main>
    );
  }
}
