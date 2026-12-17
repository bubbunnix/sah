import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Archive ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; path?: string };
        if (parsed.error) {
          friendly = `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
        }
      } catch {
        // non-JSON error message
      }
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#0E0B12] text-[#EDE8F0]">
          <div className="max-w-lg w-full rounded-xl border border-[#342A40] bg-[#16121D] p-8 space-y-4">
            <h1 className="font-display text-2xl font-semibold text-[#E8D5B5]">
              Archive Interrupted
            </h1>
            <p className="text-sm text-[#B8AFC4] leading-relaxed">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#C6A15B] text-[#140F1A] hover:bg-[#D5B26E] transition-colors"
            >
              Reload Archive
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
