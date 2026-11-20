"use client";

import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface PanelErrorBoundaryProps {
  readonly title: string;
  readonly children: React.ReactNode;
}

interface PanelErrorBoundaryState {
  readonly errorMessage: string | null;
}

export class PanelErrorBoundary extends React.Component<
  PanelErrorBoundaryProps,
  PanelErrorBoundaryState
> {
  constructor(props: PanelErrorBoundaryProps) {
    super(props);
    this.state = { errorMessage: null };
  }

  static getDerivedStateFromError(error: unknown): PanelErrorBoundaryState {
    const message =
      error instanceof Error ? error.message : "Unexpected rendering error";
    return { errorMessage: message };
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <section className="rounded-xl border border-rose-500/40 bg-rose-950/25 p-5 text-xs text-rose-200">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-rose-400" />
              <span>{this.props.title} failed to render</span>
            </div>
            <button
              type="button"
              onClick={() => this.setState({ errorMessage: null })}
              className="inline-flex items-center gap-1 rounded-md border border-rose-400/30 bg-rose-500/15 px-2.5 py-1 text-[11px] hover:bg-rose-500/25"
            >
              <RotateCcw className="h-3 w-3" />
              Retry
            </button>
          </div>
          <p className="mt-2 font-mono text-[11px] text-rose-300/80">
            {this.state.errorMessage}
          </p>
        </section>
      );
    }

    return this.props.children;
  }
}
