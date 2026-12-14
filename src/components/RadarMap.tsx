"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Pause, Play, Radar } from "lucide-react";
import type { LocationConfig } from "@/lib/config/locations";
import type { ConvectiveApiResponse } from "@/lib/types/dashboard";
import type { ActiveAlert } from "@/providers/nws/client";
import { Badge } from "@/components/ui/Primitives";

const RadarMapInner = dynamic(() => import("./RadarMapInner"), {
  ssr: false,
  loading: () => (
    <div className="flex h-80 w-full items-center justify-center rounded-2xl border border-border bg-surface-calm text-xs text-muted">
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
    <section className="sanctuary-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Radar className="h-4 w-4 text-teal-bright" />
          <div>
            <h2 className="font-display text-base font-semibold tracking-tight text-text">
              {location.nexradSite} NEXRAD Radar &amp; Convective Awareness
            </h2>
            <p className="text-xs text-muted">
              IEM composite reflectivity loop · SPC Day 1:{" "}
              <strong className="num font-semibold text-text">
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

      <div className="mt-4 overflow-hidden rounded-2xl border border-border">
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
        <div className="mt-3.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-text transition hover:bg-surface-hover"
          >
            {playing ? (
              <>
                <Pause className="h-3.5 w-3.5 text-accent-bright" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 text-accent-bright" /> Loop 50m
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
            className="h-1.5 flex-1 cursor-pointer accent-teal"
          />
          <Badge tone="teal" className="num w-14 justify-center">
            {activeFrame?.label ?? "Live"}
          </Badge>
        </div>
      )}

      {/* Nearby Local Storm Reports */}
      {convective && convective.localStormReports.length > 0 && (
        <div className="mt-4 border-t border-border pt-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Recent Local Storm Reports (24h, ~100 mi radius)
          </div>
          <ul className="mt-2 max-h-36 space-y-1.5 overflow-y-auto text-xs text-text-secondary">
            {convective.localStormReports.slice(0, 8).map((r, i) => (
              <li
                key={`${r.validAt}-${i}`}
                className="sanctuary-subcard flex items-baseline justify-between gap-2 px-3 py-1.5"
              >
                <span className="truncate">
                  <strong className="text-amber-bright">{r.type}</strong>
                  {r.magnitude ? ` (${r.magnitude})` : ""} — {r.location}
                </span>
                <span className="num shrink-0 text-[10px] text-muted">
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
  readonly active: boolean;
  readonly label: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`cursor-pointer rounded-full border px-3 py-1 font-medium transition-colors ${
        active
          ? "border-teal/35 bg-teal-soft text-teal-bright"
          : "border-border bg-surface-calm text-muted hover:text-text"
      }`}
    >
      {label}
    </button>
  );
}
