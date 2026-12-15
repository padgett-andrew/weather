import { Errored, type ParentProps } from "solid-js";
import { AlertTriangle, RotateCcw } from "@/components/ui/Icons";

interface PanelErrorBoundaryProps extends ParentProps {
  readonly title: string;
}

export function PanelErrorBoundary(props: PanelErrorBoundaryProps) {
  return (
    <Errored
      fallback={(err, reset) => (
        <section class="rounded-2xl bg-rose-soft p-5 text-xs text-rose-bright">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 font-semibold">
              <AlertTriangle class="h-4 w-4" />
              <span>{props.title} failed to render</span>
            </div>
            <button
              type="button"
              onClick={() => reset()}
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface/75 px-3.5 py-1.5 text-xs font-medium text-text transition hover:bg-surface sm:min-h-[34px]"
            >
              <RotateCcw class="h-3.5 w-3.5" />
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
