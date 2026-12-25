import { createMemo, For, Show } from "solid-js";
import { WeatherSvgChart } from "@/components/charts/SvgCharts";
import { AlertOctagon, Snowflake, Thermometer } from "@/components/ui/Icons";
import { Badge, InfoHint, MetricTile, Skeleton, useChartTheme } from "@/components/ui/Primitives";
import { PTYPE_META } from "@/lib/explainers";
import type { NwsGridpointSnowSummary, WinterRealitySummary } from "@/lib/types/weather";
import { convertTempFromF, formatTemp, useTempUnit } from "@/lib/units-preference";
import { formatHourTick } from "@/services/domain/forecast-utils";
import { cToF } from "@/services/domain/units";

interface WinterRealityPanelProps {
  readonly winter: WinterRealitySummary | null;
  readonly nwsSnow?: NwsGridpointSnowSummary | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

const ACTIVE_PTYPES = new Set(["all-snow", "mixed-rain-snow", "freezing-rain-risk", "all-rain"]);

function slrCharacter(slr: number | null | undefined): string | null {
  if (slr === null || slr === undefined) return null;
  if (slr >= 15) return "Fluffy";
  if (slr >= 10) return "Typical";
  return "Heavy, wet";
}

interface StormVolumeItem {
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
}

function formatSnowTotal(v: number): string {
  return Math.abs(v - Math.round(v)) < 0.05 ? `${Math.round(v)}"` : `${v.toFixed(1)}"`;
}

function buildNwsSnowVolumeItem(
  nws: NwsGridpointSnowSummary | null | undefined
): StormVolumeItem | null {
  const nwsTotal = nws?.totalSnow96hIn ?? 0;
  if (nwsTotal < 0.1) return null;
  const details: string[] = [];
  if ((nws?.totalQpf96hIn ?? 0) >= 0.05)
    details.push(`(${nws!.totalQpf96hIn!.toFixed(2)}" liquid)`);
  if ((nws?.totalIce96hIn ?? 0) >= 0.01) details.push(`+ ${nws!.totalIce96hIn!.toFixed(2)}" ice`);
  return {
    label: "NWS 96h forecast",
    value: formatSnowTotal(nwsTotal),
    detail: details.length > 0 ? details.join(" ") : undefined,
  };
}

function buildStormVolumeItems(
  w: WinterRealitySummary | null,
  nws: NwsGridpointSnowSummary | null | undefined
): readonly StormVolumeItem[] {
  const items: StormVolumeItem[] = [];
  const nwsItem = buildNwsSnowVolumeItem(nws);
  if (nwsItem) {
    items.push(nwsItem);
  } else if ((w?.totalSnowIn ?? 0) >= 0.1) {
    const liq = w?.totalPrecipIn ?? 0;
    items.push({
      label: `${w?.windowHours ?? 96}h snow`,
      value: formatSnowTotal(w!.totalSnowIn!),
      detail: liq >= 0.05 ? `(${liq.toFixed(2)}" liquid)` : undefined,
    });
  }
  const peakRate = w?.peakSnowRateInPerHr ?? 0;
  if (peakRate >= 0.1) {
    items.push({
      label: "Peak rate",
      value: `${formatSnowTotal(peakRate)}/hr`,
      detail: w?.peakSnowTime ? formatHourTick(w.peakSnowTime, true) : undefined,
    });
  }
  return items;
}

function WinterRealitySkeleton() {
  return (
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
        <For each={[0, 1, 2, 3]}>{() => <Skeleton class="h-[68px] w-full rounded-[14px]" />}</For>
      </div>
      <Skeleton class="h-56 w-full rounded-2xl" />
    </section>
  );
}

export function WinterRealityPanel(props: WinterRealityPanelProps) {
  const getChartTheme = useChartTheme();
  const tempUnit = useTempUnit();

  const sampled = createMemo(() => {
    if (!props.winter) return [];
    const unit = tempUnit.unit();
    const hourly = props.winter.hourly;
    return hourly
      .filter((_, idx) => idx % 2 === 0 || idx === hourly.length - 1)
      .map((h) => ({
        label: formatHourTick(h.validTime, true),
        temp2m: convertTempFromF(h.temp2mF, unit),
        temp850: convertTempFromF(cToF(h.temp850C), unit),
      }));
  });

  const freezingRef = () => (tempUnit.unit() === "C" ? 0 : 32);

  const showFreezingLine = createMemo(() => {
    const temps: number[] = [];
    for (const pt of sampled()) {
      if (pt.temp2m !== null) temps.push(pt.temp2m);
      if (pt.temp850 !== null) temps.push(pt.temp850);
    }
    if (temps.length === 0) return false;
    const freeze = freezingRef();
    const pad = tempUnit.unit() === "C" ? 5 : 8;
    return Math.min(...temps) <= freeze + pad && Math.max(...temps) >= freeze - pad;
  });

  const activePType = () => {
    const code = props.winter?.dominantPType;
    return code && ACTIVE_PTYPES.has(code) ? (PTYPE_META[code] ?? null) : null;
  };

  const stormVolumeItems = createMemo(() => buildStormVolumeItems(props.winter, props.nwsSnow));
  const effectiveSlr = (): number | null => {
    const nwsSlr = props.nwsSnow?.impliedSlr;
    if (nwsSlr !== null && nwsSlr !== undefined && nwsSlr > 0) return Math.round(nwsSlr);
    return props.winter?.estimatedSlr ?? null;
  };
  const showSnowRatio = () => effectiveSlr() !== null;
  const showRefreeze = () =>
    props.winter?.refreezeRisk === "high" || props.winter?.refreezeRisk === "watch";

  const tileGridClass = () => {
    const count = 2 + (showSnowRatio() ? 1 : 0) + (showRefreeze() ? 1 : 0);
    if (count === 2) return "grid grid-cols-2 gap-2.5";
    if (count === 3) {
      return "grid grid-cols-2 gap-2.5 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1";
    }
    return "grid grid-cols-2 gap-2.5 sm:grid-cols-4";
  };

  const aloftRangeLabel = () => {
    const minF = cToF(props.winter?.minTemp850C);
    const maxF = cToF(props.winter?.maxTemp850C);
    if (minF === null || maxF === null) return "—";
    return `${formatTemp(minF, tempUnit.unit())}–${formatTemp(maxF, tempUnit.unit())}`;
  };

  return (
    <Show when={!(props.loading && !props.winter)} fallback={<WinterRealitySkeleton />}>
      <section class="space-y-4 border-t border-border/60 pt-7 sm:pt-8">
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex items-center gap-2">
            <Snowflake class="h-4 w-4 shrink-0 text-accent-bright" />
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">
              Thermal Profile
            </h2>
            <Show when={props.onExplain}>
              <InfoHint
                label="Explain thermal profile and snow ratio"
                onClick={() => props.onExplain!()}
              />
            </Show>
          </div>
          <Show when={activePType()}>{(pt) => <Badge tone={pt().tone}>{pt().label}</Badge>}</Show>
        </div>

        <Show when={stormVolumeItems().length > 0}>
          <div class="num flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <For each={stormVolumeItems()}>
              {(item, idx) => (
                <>
                  <Show when={idx() > 0}>
                    <span aria-hidden="true">·</span>
                  </Show>
                  <span>
                    {item.label}{" "}
                    <strong class="font-semibold text-teal-bright">{item.value}</strong>
                    <Show when={item.detail}>{(d) => <span> {d()}</span>}</Show>
                  </span>
                </>
              )}
            </For>
          </div>
        </Show>

        <div class={tileGridClass()}>
          <Show when={showSnowRatio()}>
            <MetricTile
              label="Snow Ratio"
              value={`${effectiveSlr()}:1`}
              sub={slrCharacter(effectiveSlr())}
            />
          </Show>
          <MetricTile label="Aloft (~5,000 ft)" value={aloftRangeLabel()} sub="850 hPa layer" />
          <MetricTile
            label="Freezing Level"
            value={
              props.winter?.minFreezingLevelFt !== null &&
              props.winter?.minFreezingLevelFt !== undefined
                ? `${props.winter.minFreezingLevelFt.toLocaleString()} ft`
                : "—"
            }
          />
          <Show when={showRefreeze()}>
            <MetricTile
              label="Refreeze Risk"
              value={props.winter?.refreezeRisk === "high" ? "High" : "Watch"}
              sub={props.winter?.rainSnowLineRisk ? "Rain/snow line" : null}
              accent={
                props.winter?.refreezeRisk === "high" ? "text-rose-bright" : "text-amber-bright"
              }
            />
          </Show>
        </div>

        <Show when={props.winter?.refreezeReason}>
          {(reason) => (
            <div
              class={[
                "flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs",
                props.winter?.refreezeRisk === "high"
                  ? "bg-rose-soft text-rose-bright"
                  : "bg-amber-soft text-amber-bright",
              ]}
            >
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
                  ? [
                      {
                        value: freezingRef(),
                        color: getChartTheme().amber,
                        label: `${freezingRef()}°`,
                      },
                    ]
                  : undefined
              }
              series={[
                {
                  id: "sfc",
                  label: "Surface",
                  color: getChartTheme().accent,
                  values: sampled().map((d) => d.temp2m),
                  strokeWidth: 2,
                  unit: "°",
                },
                {
                  id: "aloft",
                  label: "Aloft (~5,000 ft)",
                  color: getChartTheme().amber,
                  values: sampled().map((d) => d.temp850),
                  dashed: true,
                  strokeWidth: 2,
                  unit: "°",
                },
              ]}
            />
          </Show>
        </div>
      </section>
    </Show>
  );
}
