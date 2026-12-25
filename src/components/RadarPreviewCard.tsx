import { useTheme } from "@apadgett/design/solid";
import { createMemo, For, Show } from "solid-js";
import { Radar } from "@/components/ui/Icons";
import { isUsLocation, type LocationConfig } from "@/lib/config/locations";
import type { ConvectiveApiResponse } from "@/lib/types/dashboard";
import { formatSpcCategory } from "@/services/domain/convective-format";
import { latLonToSlippyTile } from "@/services/domain/sky-mood";

interface RadarPreviewCardProps {
  readonly location: LocationConfig;
  readonly convective: ConvectiveApiResponse | null;
  readonly onOpenRadar: () => void;
}

const PREVIEW_ZOOM = 6;
const IEM_LIVE_RADAR_TILE =
  "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913";

/**
 * Lightweight static-tile radar preview card shown on the Today view for US
 * locations. Loads zero Leaflet JavaScript until the user opens the Radar tab.
 */
export function RadarPreviewCard(props: RadarPreviewCardProps) {
  const theme = useTheme();
  const isUs = () => isUsLocation(props.location);

  const tileGrid = createMemo(() => {
    const center = latLonToSlippyTile(props.location.lat, props.location.lon, PREVIEW_ZOOM);
    const maxTile = (1 << PREVIEW_ZOOM) - 1;
    const xs = [center.x - 1, center.x, center.x + 1].map((tx) =>
      Math.max(0, Math.min(maxTile, tx))
    );
    return {
      xs,
      y: center.y,
      pinX: 100 + center.fracX * 100,
      pinY: center.fracY * 100,
    };
  });

  const spcLabel = () => formatSpcCategory(props.convective?.spcDay1Category);
  const reportCount = () => props.convective?.localStormReports.length ?? 0;
  const baseStyle = () => `${theme.resolved()}_nolabels`;
  const labelsStyle = () => `${theme.resolved()}_only_labels`;

  return (
    <Show when={isUs()}>
      <button
        type="button"
        onClick={() => props.onOpenRadar()}
        class="group relative block min-h-[44px] w-full cursor-pointer overflow-hidden rounded-[var(--pd-radius-card)] bg-surface-panel text-left transition hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <div class="relative h-36 w-full overflow-hidden bg-surface-sunken sm:h-40">
          <div class="grid h-full w-full grid-cols-3">
            <For each={tileGrid().xs}>
              {(tx) => (
                <div class="relative h-full w-full overflow-hidden">
                  <img
                    src={`/api/tiles/basemap/${PREVIEW_ZOOM}/${tx}/${tileGrid().y}?style=${baseStyle()}&v=3`}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    class="h-full w-full object-cover"
                  />
                  <img
                    src={`${IEM_LIVE_RADAR_TILE}/${PREVIEW_ZOOM}/${tx}/${tileGrid().y}.png`}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    class="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-75"
                  />
                  <img
                    src={`/api/tiles/basemap/${PREVIEW_ZOOM}/${tx}/${tileGrid().y}?style=${labelsStyle()}&v=3`}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    class="pointer-events-none absolute inset-0 h-full w-full object-cover"
                  />
                </div>
              )}
            </For>
          </div>

          <svg
            viewBox="0 0 300 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 h-full w-full"
          >
            <circle
              cx={tileGrid().pinX}
              cy={tileGrid().pinY}
              r="9"
              fill="var(--pd-color-accent-solid)"
              opacity="0.28"
            />
            <circle
              cx={tileGrid().pinX}
              cy={tileGrid().pinY}
              r="4"
              fill="var(--pd-color-accent-bright)"
              stroke="var(--pd-color-bg)"
              stroke-width="1.8"
            />
          </svg>

          <div class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-surface-panel/95 via-surface-panel/55 to-transparent" />
          <div class="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-4 py-3">
            <div class="flex min-w-0 items-center gap-2">
              <Radar class="h-4 w-4 shrink-0 text-teal-bright" />
              <span class="font-display text-sm font-semibold text-text">Live Radar</span>
              <span class="sr-only">
                {" "}
                for {props.location.name}, {props.location.state}
              </span>
              <Show when={spcLabel()}>
                {(lbl) => <span class="truncate text-xs text-amber-bright">· {lbl()}</span>}
              </Show>
              <Show when={!spcLabel() && reportCount() > 0}>
                <span class="num truncate text-xs text-text-secondary">
                  · {reportCount()} {reportCount() === 1 ? "report" : "reports"}
                </span>
              </Show>
            </div>
            <span class="shrink-0 text-xs font-medium text-accent-bright transition group-hover:translate-x-0.5 motion-reduce:transform-none">
              Open map →
            </span>
          </div>
        </div>
      </button>
    </Show>
  );
}
