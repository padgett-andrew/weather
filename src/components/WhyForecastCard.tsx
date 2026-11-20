"use client";

import { useMemo, useState } from "react";
import { Activity, CloudRain, TrendingDown, TrendingUp, Zap } from "lucide-react";
import type {
  EnsembleApiResponse,
  ModelsApiResponse,
} from "@/lib/types/dashboard";
import { deconstructPop } from "@/services/pop-deconstruct";

interface WhyForecastCardProps {
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly loading: boolean;
}

type HorizonKey = "h24" | "h48" | "h72";

const REGIME_LABELS: Record<string, { label: string; tone: string }> = {
  dry: { label: "Dry / Subsidence", tone: "bg-slate-800 text-slate-300" },
  "convective-popups": {
    label: "Diurnal / Scattered Convective",
    tone: "bg-amber-500/15 text-amber-300 border border-amber-500/30",
  },
  "organized-convective": {
    label: "Organized Convective / MCS Signal",
    tone: "bg-rose-500/15 text-rose-300 border border-rose-500/30",
  },
  "mixed-frontal": {
    label: "Mixed Frontal / Showery",
    tone: "bg-sky-500/15 text-sky-300 border border-sky-500/30",
  },
  "stratiform-synoptic": {
    label: "Stratiform / Synoptic System",
    tone: "bg-indigo-500/15 text-indigo-300 border border-indigo-500/30",
  },
  unknown: { label: "Analyzing Regime", tone: "bg-slate-800 text-slate-400" },
};

export function WhyForecastCard({
  ensemble,
  models,
  loading,
}: WhyForecastCardProps) {
  const [horizon, setHorizon] = useState<HorizonKey>("h24");

  const activeWindow = ensemble?.windows[horizon] ?? null;

  const deconstruction = useMemo(() => {
    if (!ensemble) return null;
    const ps = models?.primarySeries;
    return deconstructPop({
      window24h: ensemble.windows.h24,
      rainMm: ps?.rainMm ?? [],
      showersMm: ps?.showersMm ?? [],
      capeJKg: ps?.capeJKg ?? [],
      pressureMslHpa: ps?.pressureMslHpa ?? [],
    });
  }, [ensemble, models]);

  if (loading && !ensemble) {
    return (
      <div className="h-72 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
    );
  }

  const regimeBadge =
    REGIME_LABELS[deconstruction?.regime ?? "unknown"] ?? REGIME_LABELS.unknown;
  const agreement = activeWindow?.agreementPct;

  return (
    <section className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/75 p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CloudRain className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
              Why This Forecast?
            </h2>
          </div>
          <div className="flex rounded-lg border border-slate-800 bg-slate-950/60 p-0.5 text-xs">
            {(["h24", "h48", "h72"] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setHorizon(key)}
                className={`rounded-md px-2.5 py-1 font-mono transition-colors ${
                  horizon === key
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {key.slice(1)}h
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold text-slate-100">
            {deconstruction?.headline ?? "Loading ensemble breakdown..."}
          </h3>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${regimeBadge.tone}`}
          >
            {regimeBadge.label}
          </span>
        </div>

        <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
          {deconstruction?.detail ??
            "Comparing GEFS, ECMWF, and ICON individual members to separate probability of occurrence from conditional intensity."}
        </p>

        {/* Agreement Bar */}
        <div className="mt-4 rounded-lg border border-slate-800/90 bg-slate-950/60 p-3.5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-slate-400">
              Ensemble Member Agreement ({horizon.slice(1)}h ≥ 0.01&quot;)
            </span>
            <span className="font-mono text-sm font-semibold text-sky-300">
              {agreement !== null && agreement !== undefined ? `${agreement}%` : "—"}{" "}
              <span className="text-xs font-normal text-slate-500">
                ({activeWindow?.wetMembers ?? 0}/{activeWindow?.validMembers ?? 0} members)
              </span>
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all"
              style={{ width: `${agreement ?? 0}%` }}
            />
          </div>
        </div>

        {/* Key Deconstruction Metrics */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricTile
            label="Unconditional QPF"
            value={
              activeWindow?.qpfIn.p50 !== null && activeWindow?.qpfIn.p50 !== undefined
                ? `${activeWindow.qpfIn.p50.toFixed(2)}"`
                : "—"
            }
            sub={`P10 ${activeWindow?.qpfIn.p10?.toFixed(2) ?? "—"} / P90 ${activeWindow?.qpfIn.p90?.toFixed(2) ?? "—"}`}
          />
          <MetricTile
            label="If It Hits (Wet P50)"
            value={
              activeWindow?.conditionalQpfIn.p50 !== null &&
              activeWindow?.conditionalQpfIn.p50 !== undefined
                ? `${activeWindow.conditionalQpfIn.p50.toFixed(2)}"`
                : "Dry"
            }
            sub={`Wet P90: ${activeWindow?.conditionalQpfIn.p90?.toFixed(2) ?? "—"}"`}
            accent="text-cyan-300"
          />
          <MetricTile
            label="Convective / CAPE"
            value={
              deconstruction?.peakCapeJKg !== null &&
              deconstruction?.peakCapeJKg !== undefined
                ? `${deconstruction.peakCapeJKg} J/kg`
                : "—"
            }
            sub={
              deconstruction?.convectiveSharePct !== null &&
              deconstruction?.convectiveSharePct !== undefined
                ? `${deconstruction.convectiveSharePct}% showery`
                : "No precip split"
            }
            icon={<Zap className="h-3 w-3 text-amber-400" />}
          />
          <MetricTile
            label="6h MSLP Trend"
            value={
              deconstruction?.pressureDelta6hHpa !== null &&
              deconstruction?.pressureDelta6hHpa !== undefined
                ? `${deconstruction.pressureDelta6hHpa > 0 ? "+" : ""}${deconstruction.pressureDelta6hHpa} hPa`
                : "—"
            }
            sub={deconstruction?.pressureTrend.replace("-", " ") ?? "unknown"}
            icon={
              (deconstruction?.pressureDelta6hHpa ?? 0) < 0 ? (
                <TrendingDown className="h-3 w-3 text-rose-400" />
              ) : (deconstruction?.pressureDelta6hHpa ?? 0) > 0 ? (
                <TrendingUp className="h-3 w-3 text-emerald-400" />
              ) : (
                <Activity className="h-3 w-3 text-slate-400" />
              )
            }
          />
        </div>
      </div>

      {ensemble && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-500">
          <span className="font-mono">
            Suites: GEFS ({ensemble.modelCounts.gfs_seamless ?? 0}) · ECMWF (
            {ensemble.modelCounts.ecmwf_ifs025 ?? 0}) · ICON (
            {ensemble.modelCounts.icon_seamless ?? 0})
          </span>
          <span>
            Upper-air regime source: {models?.primarySeries?.sourceModel ?? "—"}
          </span>
        </div>
      )}
    </section>
  );
}

function MetricTile({
  label,
  value,
  sub,
  accent = "text-slate-100",
  icon,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5">
      <div className="flex items-center gap-1 text-[11px] text-slate-400">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className={`mt-1 font-mono text-base font-semibold ${accent}`}>
        {value}
      </div>
      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
        {sub}
      </div>
    </div>
  );
}
