"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Pause, Play, Radar } from "lucide-react";
import type { LocationConfig } from "@/lib/config/locations";
import type { ConvectiveApiResponse } from "@/lib/types/dashboard";
import type { ActiveAlert } from "@/providers/nws/client";

const RadarMapInner = dynamic(() => import("./RadarMapInner"), {
  ssr: false,
  loading: () => (
    <div className="flex h-80 w-full items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-500">
      Loading NEXRAD radar...
    </div>
  ),
});

interface RadarMapProps {
  readonly location: LocationConfig;
  readonly convective: ConvectiveApiResponse | null;
  readonly alerts: readonly ActiveAlert[];
}

export function RadarMap({ location, convective, alerts }: RadarMapProps) {
  const frames = convective?.nexradFrames ?? [];
  const [frameIdx, setFrameIdx] = useState(10);
  const [playing, setPlaying] = useState(false);
  const [showRadar, setShowRadar] = useState(true);
  const [showSpc, setShowSpc] = useState(true);
  const [showAlerts, setShowAlerts] = useState(true);

  useEffect(() => {
    if (!playing || frames.length === 0) return;
    const id = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % frames.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [playing, frames.length]);

  const safeIdx = frames.length > 0 ? Math.min(frameIdx, frames.length - 1) : 0;
  const activeFrame = frames[safeIdx];

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radar className="h-4 w-4 text-emerald-400" />
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-emerald-300">
              {location.nexradSite} NEXRAD Radar &amp; Convective Awareness
            </h2>
            <p className="text-xs text-slate-400">
              IEM composite reflectivity loop · SPC Day 1:{" "}
              <strong className="font-mono text-slate-200">
                {convective?.spcDay1Category ?? "—"}
              </strong>{" "}
              · {convective?.localStormReports.length ?? 0} LSRs (24h)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <LayerToggle
            active={showRadar}
            label="NEXRAD"
            onClick={() => setShowRadar((v) => !v)}
          />
          <LayerToggle
            active={showSpc}
            label="SPC Day 1"
            onClick={() => setShowSpc((v) => !v)}
          />
          <LayerToggle
            active={showAlerts}
            label={`Alerts (${alerts.length})`}
            onClick={() => setShowAlerts((v) => !v)}
          />
        </div>
      </div>

      <div className="mt-3">
        <RadarMapInner
          location={location}
          frames={frames}
          activeFrameIndex={safeIdx}
          showRadar={showRadar}
          showSpc={showSpc}
          showAlerts={showAlerts}
          spcDay1GeoJson={convective?.spcDay1GeoJson ?? null}
          alerts={alerts}
          localStormReports={convective?.localStormReports ?? []}
        />
      </div>

      {/* Radar loop controls */}
      {frames.length > 0 && (
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
          >
            {playing ? (
              <>
                <Pause className="h-3.5 w-3.5" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" /> Loop 50m
              </>
            )}
          </button>
          <input
            type="range"
            min={0}
            max={frames.length - 1}
            value={safeIdx}
            onChange={(e) => {
              setPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            aria-label="Radar frame timeline"
            className="h-1.5 flex-1 cursor-pointer accent-emerald-400"
          />
          <span className="w-12 text-right font-mono text-xs text-emerald-300">
            {activeFrame?.label ?? "Live"}
          </span>
        </div>
      )}

      {/* Nearby Local Storm Reports */}
      {convective && convective.localStormReports.length > 0 && (
        <div className="mt-3 border-t border-slate-800/80 pt-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Recent Local Storm Reports (24h, ~100 mi radius)
          </div>
          <ul className="mt-2 max-h-28 space-y-1 overflow-y-auto text-xs text-slate-300">
            {convective.localStormReports.slice(0, 8).map((r, i) => (
              <li
                key={`${r.validAt}-${i}`}
                className="flex items-baseline justify-between gap-2 rounded bg-slate-950/50 px-2.5 py-1"
              >
                <span className="truncate">
                  <strong className="text-amber-300">{r.type}</strong>
                  {r.magnitude ? ` (${r.magnitude})` : ""} — {r.location}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-slate-500">
                  {r.validAt ?? ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function LayerToggle({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border px-2 py-1 font-medium transition-colors ${
        active
          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
          : "border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200"
      }`}
    >
      {label}
    </button>
  );
}
