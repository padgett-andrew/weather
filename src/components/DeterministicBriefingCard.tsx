"use client";

import { Compass } from "lucide-react";
import type { WeatherNuanceSnapshot } from "@/services/nuance-synthesis";
import { Badge } from "@/components/ui/Primitives";

interface DeterministicBriefingCardProps {
  readonly locationLabel: string;
  readonly nuance: WeatherNuanceSnapshot;
}

/**
 * Instant, deterministic meteorological synthesis rendered at the top of the
 * Discussion tab with zero external LLM latency or API-key dependency.
 */
export function DeterministicBriefingCard({
  locationLabel,
  nuance,
}: DeterministicBriefingCardProps) {
  return (
    <section className="hero-card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-accent-bright" />
          <span className="text-xs font-semibold uppercase tracking-wider text-accent-bright">
            Instant Deterministic Synthesis
          </span>
        </div>
        <Badge tone="neutral">{locationLabel}</Badge>
      </div>

      <div className="space-y-1">
        <h2 className="font-display text-xl font-semibold tracking-tight text-text sm:text-2xl">
          {nuance.decisionHeadline}
        </h2>
        <p className="text-sm leading-relaxed text-text-secondary">
          {nuance.decisionDetail}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {nuance.bullets.map((b) => (
          <div key={b.title} className="sanctuary-subcard space-y-1.5 p-3.5">
            <Badge tone={b.tone}>{b.title}</Badge>
            <p className="text-xs leading-relaxed text-text-secondary">
              {b.detail}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
