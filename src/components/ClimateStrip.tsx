import { Show } from "solid-js";
import type { ClimateApiResponse } from "@/lib/types/dashboard";

interface ClimateStripProps {
  readonly climateData: ClimateApiResponse | null;
}

export function ClimateStrip(props: ClimateStripProps) {
  const climate = () => props.climateData?.climate ?? null;
  const hasNormals = () => {
    const c = climate();
    return Boolean(c && (c.normalHighF !== null || c.normalLowF !== null));
  };
  const hasRecords = () => {
    const c = climate();
    return Boolean(c && (c.recordHighF !== null || c.recordLowF !== null));
  };

  return (
    <Show when={climate() && (hasNormals() || hasRecords())}>
      <div class="num flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border border-border bg-surface-calm/70 px-4 py-2.5 text-xs text-muted">
        <span class="font-medium text-text-secondary">
          {climate()!.dateLabel} Climatology ({climate()!.stationId})
        </span>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Show when={hasNormals()}>
            <span>
              Normal{" "}
              <strong class="font-semibold text-text">
                {climate()!.normalHighF !== null ? `${Math.round(climate()!.normalHighF!)}°` : "—"}{" "}
                /{" "}
                {climate()!.normalLowF !== null ? `${Math.round(climate()!.normalLowF!)}°F` : "—"}
              </strong>
            </span>
          </Show>
          <Show when={hasRecords()}>
            <span>
              Records{" "}
              <strong class="font-semibold text-text">
                {climate()!.recordHighF !== null ? `${climate()!.recordHighF}°` : "—"}
              </strong>
              {climate()!.recordHighYear ? ` (${climate()!.recordHighYear})` : ""} ·{" "}
              <strong class="font-semibold text-text">
                {climate()!.recordLowF !== null ? `${climate()!.recordLowF}°F` : "—"}
              </strong>
              {climate()!.recordLowYear ? ` (${climate()!.recordLowYear})` : ""}
            </span>
          </Show>
        </div>
      </div>
    </Show>
  );
}
