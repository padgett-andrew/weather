"use client";

import { useState } from "react";
import { BookOpen, ChevronDown, ChevronUp } from "lucide-react";
import type { MeteorologyExplainer } from "@/lib/explainers";
import { Badge } from "@/components/ui/Primitives";
import { Sheet } from "@/components/ui/Sheet";

interface ExplainerSheetProps {
  readonly explainer: MeteorologyExplainer | null;
  readonly onClose: () => void;
}

export function ExplainerSheet({ explainer, onClose }: ExplainerSheetProps) {
  const [showRef, setShowRef] = useState(false);

  return (
    <Sheet
      open={Boolean(explainer)}
      onClose={() => {
        setShowRef(false);
        onClose();
      }}
      title={explainer?.title ?? "Meteorology Context"}
      subtitle={explainer?.category}
    >
      {explainer && (
        <div className="space-y-4">
          {explainer.currentReading && (
            <div className="sanctuary-subcard flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                Current signal
              </span>
              <Badge tone={explainer.tone} className="num">
                {explainer.currentReading}
              </Badge>
            </div>
          )}

          <SectionBlock heading="What it is" body={explainer.whatItIs} />
          <SectionBlock heading="How today reads" body={explainer.howTodayReads} />
          <SectionBlock heading="Why it matters" body={explainer.whyItMatters} />

          <div className="border-t border-border pt-3">
            <button
              type="button"
              onClick={() => setShowRef((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between text-xs font-medium text-muted transition hover:text-text"
            >
              <span className="inline-flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-accent-bright" />
                Meteorological reference
              </span>
              {showRef ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            {showRef && (
              <p className="mt-2 rounded-xl border border-border bg-surface-calm px-3.5 py-2.5 text-xs leading-relaxed text-text-secondary">
                {explainer.reference}
              </p>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function SectionBlock({
  heading,
  body,
}: {
  readonly heading: string;
  readonly body: string;
}) {
  return (
    <div className="space-y-1">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">
        {heading}
      </h3>
      <p className="text-sm leading-relaxed text-text-secondary">{body}</p>
    </div>
  );
}
