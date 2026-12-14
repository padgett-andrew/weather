"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 text-center">
      <div className="sanctuary-card w-full p-6">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-rose-soft text-rose-bright">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h1 className="mt-3 font-display text-lg font-semibold text-text">
          Dashboard hit a client error
        </h1>
        <p className="sanctuary-subcard mt-2 break-words p-3 font-mono text-xs text-rose-bright">
          {error.message || "Unexpected application error"}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface-elevated px-4 py-2 text-xs font-medium text-text hover:bg-surface-hover"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Try Again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="cursor-pointer rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent hover:bg-accent-bright"
          >
            Hard Reload
          </button>
        </div>
      </div>
    </main>
  );
}
