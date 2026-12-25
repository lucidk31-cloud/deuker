'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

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
    return {
      hasError: true,
      message: error?.message || 'Er is een onverwachte applicatiefout opgetreden.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('DEUKER ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090A0C] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl border border-[#EF4444]/40 bg-[#141619] p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#EF4444]">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="text-lg font-semibold font-display">
                Toepassingsfout opgetreden
              </h2>
            </div>
            <p className="text-sm text-[#9198A1] leading-relaxed">
              {this.state.message}
            </p>
            <p className="text-xs text-[#9198A1] border-t border-white/10 pt-3">
              Lokale inspectiegegevens en herstelconcepten in IndexedDB blijven bewaard.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                if (typeof window !== 'undefined') window.location.reload();
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] text-white font-medium text-sm px-4 py-2.5 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Applicatie opnieuw laden
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
