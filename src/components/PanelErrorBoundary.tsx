import { Errored, type ParentProps } from "solid-js";
import { AlertTriangle, RotateCcw } from "@/components/ui/Icons";

interface PanelErrorBoundaryProps extends ParentProps {
  readonly title: string;
}

export function PanelErrorBoundary(props: PanelErrorBoundaryProps) {
  return (
    <Errored
      fallback={(err, reset) => (
        <section class="rounded-2xl border border-rose/35 bg-rose-soft p-5 text-xs text-rose-bright">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 font-semibold">
              <AlertTriangle class="h-4 w-4" />
              <span>{props.title} failed to render</span>
            </div>
            <button
              type="button"
              onClick={() => reset()}
              class="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose/30 bg-surface/60 px-3 py-1 text-[11px] font-medium text-text hover:bg-surface"
            >
              <RotateCcw class="h-3 w-3" />
              Retry
            </button>
          </div>
          <p class="mt-2 font-mono text-[11px] opacity-85">
            {err() instanceof Error ? (err() as Error).message : "Unexpected rendering error"}
          </p>
        </section>
      )}
    >
      {props.children}
    </Errored>
  );
}
