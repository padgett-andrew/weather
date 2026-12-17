import { createMemo, For, Show } from "solid-js";
import { WeatherSvgChart } from "@/components/charts/SvgCharts";
import { AlertOctagon, Snowflake, Thermometer } from "@/components/ui/Icons";
import {
  Badge,
  InfoHint,
  Skeleton,
  useChartTheme,
  type SemanticTone,
} from "@/components/ui/Primitives";
import { formatShortHour } from "@/lib/types/dashboard";
import type { WinterRealitySummary } from "@/services/winter-metrics";

interface WinterRealityPanelProps {
  readonly winter: WinterRealitySummary | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

const PTYPE_META: Record<string, { label: string; tone: SemanticTone }> = {
  "all-snow": { label: "All Snow", tone: "teal" },
  "mixed-rain-snow": { label: "Rain / Snow Line Risk", tone: "amber" },
  "freezing-rain-risk": { label: "Freezing Rain Risk", tone: "rose" },
  "all-rain": { label: "All Rain", tone: "accent" },
  dry: { label: "Dry", tone: "neutral" },
  unknown: { label: "Unavailable", tone: "neutral" },
};

function cToRoundedF(c: number): number {
  return Math.round((c * 9) / 5 + 32);
}

function slrCharacter(slr: number | null | undefined): string {
  if (slr === null || slr === undefined) return "No snow signal";
  if (slr >= 15) return "Dry, fluffy snow";
  if (slr >= 10) return "Typical snow";
  return "Heavy, wet snow";
}

export function WinterRealityPanel(props: WinterRealityPanelProps) {
  const getChartTheme = useChartTheme();

  const sampled = createMemo(() => {
    if (!props.winter) return [];
    return props.winter.hourly
      .filter((_, idx) => idx % 2 === 0)
      .map((h) => ({
        label: formatShortHour(h.validTime),
        temp2mF: h.temp2mF,
        temp850F: h.temp850C !== null ? Number(((h.temp850C * 9) / 5 + 32).toFixed(1)) : null,
      }));
  });

  const showFreezingLine = createMemo(() => {
    const temps: number[] = [];
    for (const pt of sampled()) {
      if (pt.temp2mF !== null) temps.push(pt.temp2mF);
      if (pt.temp850F !== null) temps.push(pt.temp850F);
    }
    if (temps.length === 0) return false;
    return Math.min(...temps) <= 40 && Math.max(...temps) >= 20;
  });

  const pTypeInfo = () => PTYPE_META[props.winter?.dominantPType ?? "unknown"] ?? PTYPE_META.unknown!;

  return (
    <Show
      when={!(props.loading && !props.winter)}
      fallback={
        <section
          role="status"
          aria-label="Loading thermal profile"
          class="space-y-4 border-t border-border/60 pt-7 sm:pt-8"
        >
          <div class="flex flex-wrap items-center justify-between gap-2.5">
            <Skeleton class="h-6 w-44 max-w-full rounded-lg" />
            <Skeleton class="h-6 w-24 rounded-full" />
          </div>
          <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <For each={[0, 1, 2, 3]}>
              {() => <Skeleton class="h-[74px] w-full rounded-[14px]" />}
            </For>
          </div>
          <Skeleton class="h-56 w-full rounded-2xl" />
        </section>
      }
    >
      <section class="space-y-4 border-t border-border/60 pt-7 sm:pt-8">
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex items-center gap-2">
            <Snowflake class="h-4 w-4 shrink-0 text-accent-bright" />
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">
              Thermal Profile
            </h2>
            <Show when={props.onExplain}>
              <InfoHint
                label="Explain 850 hPa thermal profile and snow-to-liquid ratio"
                onClick={() => props.onExplain!()}
              />
            </Show>
          </div>
          <Badge tone={pTypeInfo().tone}>{pTypeInfo().label}</Badge>
        </div>

        <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <StatBox
            label="Snow Ratio"
            value={
              props.winter?.estimatedSlr !== null && props.winter?.estimatedSlr !== undefined
                ? `${props.winter.estimatedSlr}:1`
                : "—"
            }
            sub={slrCharacter(props.winter?.estimatedSlr)}
          />
          <StatBox
            label="850 hPa Range"
            value={
              props.winter?.minTemp850C !== null &&
              props.winter?.minTemp850C !== undefined &&
              props.winter?.maxTemp850C !== null &&
              props.winter?.maxTemp850C !== undefined
                ? `${cToRoundedF(props.winter.minTemp850C)}° to ${cToRoundedF(props.winter.maxTemp850C)}°F`
                : "—"
            }
            sub="≤ 28°F supports snow"
          />
          <StatBox
            label="Min Freezing Level"
            value={
              props.winter?.minFreezingLevelFt !== null &&
              props.winter?.minFreezingLevelFt !== undefined
                ? `${props.winter.minFreezingLevelFt.toLocaleString()} ft`
                : "—"
            }
            sub="0 ft = freezing at ground"
          />
          <StatBox
            label="Refreeze Risk"
            value={
              props.winter?.refreezeRisk === "high"
                ? "High"
                : props.winter?.refreezeRisk === "watch"
                  ? "Watch"
                  : "Low"
            }
            sub={props.winter?.rainSnowLineRisk ? "Marginal boundary" : "Stable profile"}
            accent={
              props.winter?.refreezeRisk === "high"
                ? "text-rose-bright"
                : props.winter?.refreezeRisk === "watch"
                  ? "text-amber-bright"
                  : "text-sage-bright"
            }
          />
        </div>

        <Show when={props.winter?.refreezeReason}>
          {(reason) => (
            <div class="flex items-center gap-2 rounded-2xl bg-rose-soft px-3.5 py-2.5 text-xs text-rose-bright">
              <AlertOctagon class="h-4 w-4 shrink-0" />
              <span>{reason()}</span>
            </div>
          )}
        </Show>

        <div>
          <Show
            when={sampled().length > 0}
            fallback={
              <div class="flex h-48 items-center justify-center gap-2 text-xs text-muted">
                <Thermometer class="h-4 w-4" />
                Thermal profile unavailable.
              </div>
            }
          >
            <WeatherSvgChart
              ariaLabel="Thermal profile chart"
              labels={sampled().map((d) => d.label)}
              yUnit="°"
              height={220}
              referenceLines={
                showFreezingLine()
                  ? [{ value: 32, color: getChartTheme().amber, label: "32°F" }]
                  : undefined
              }
              series={[
                {
                  id: "sfc",
                  label: "Surface Temp",
                  color: getChartTheme().accent,
                  values: sampled().map((d) => d.temp2mF),
                  strokeWidth: 2,
                  unit: "°F",
                },
                {
                  id: "aloft",
                  label: "850 hPa Temp",
                  color: getChartTheme().amber,
                  values: sampled().map((d) => d.temp850F),
                  dashed: true,
                  strokeWidth: 2,
                  unit: "°F",
                },
              ]}
            />
          </Show>
        </div>
      </section>
    </Show>
  );
}

function StatBox(props: {
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly accent?: string;
}) {
  return (
    <div class="tonal-tile px-3.5 py-3">
      <div class="text-[11px] text-muted">{props.label}</div>
      <div class={`num mt-1 text-sm font-semibold ${props.accent ?? "text-text"}`}>
        {props.value}
      </div>
      <div class="num mt-0.5 truncate text-[11px] text-muted">{props.sub}</div>
    </div>
  );
}
