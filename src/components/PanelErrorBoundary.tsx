import { Errored, type ParentProps } from "solid-js";
import { AlertTriangle, RotateCcw } from "@/components/ui/Icons";
import { reportClientError } from "@/lib/telemetry";

interface PanelErrorBoundaryProps extends ParentProps {
  readonly title: string;
}

function logPanelError(panel: string, err: unknown): void {
  reportClientError(err, { source: "boundary", panel });
  console.error(
    JSON.stringify({
      level: "error",
      event: "panel_error_boundary",
      panel,
      name: err instanceof Error ? err.name : "UnknownError",
      message: err instanceof Error ? err.message : String(err),
      timestamp: new Date().toISOString(),
    })
  );
}

export function PanelErrorBoundary(props: PanelErrorBoundaryProps) {
  return (
    <Errored
      fallback={(err, reset) => {
        logPanelError(props.title, err());
        return (
          <section class="rounded-2xl bg-rose-soft p-5 text-xs text-rose-bright">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 font-semibold">
                <AlertTriangle class="h-4 w-4 shrink-0" />
                <span>{props.title}</span>
              </div>
              <button
                type="button"
                onClick={() => reset()}
                class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface/75 px-3.5 py-1.5 text-xs font-medium text-text transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[34px]"
              >
                <RotateCcw class="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
            <p class="mt-2 text-xs opacity-90">Couldn&apos;t load this section.</p>
          </section>
        );
      }}
    >
      {props.children}
    </Errored>
  );
}
