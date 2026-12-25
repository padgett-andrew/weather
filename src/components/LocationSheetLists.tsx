import { For, Show } from "solid-js";
import { Star } from "@/components/ui/Icons";
import type { LocationConfig } from "@/lib/config/locations";
import type { ShowcaseCityPayload } from "@/lib/location-lookup";
import type { GeocodedLocation, LocationPreviewItem } from "@/lib/types/weather";
import { formatTemp, type TempUnit } from "@/lib/units-preference";
import { WeatherIcon } from "./WeatherIcon";

export function SearchResultsList(props: {
  readonly results: readonly GeocodedLocation[];
  readonly resolving: boolean;
  readonly onPick: (loc: GeocodedLocation) => void;
}) {
  return (
    <Show when={props.results.length > 0}>
      <ul class="divide-y divide-border/50 overflow-hidden rounded-2xl bg-surface-calm">
        <For each={props.results}>
          {(r) => (
            <li>
              <button
                type="button"
                disabled={props.resolving}
                onClick={() => props.onPick(r)}
                class="flex min-h-[44px] w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs transition hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
              >
                <span class="font-medium text-text">
                  {r.name}, {r.state}
                  <Show when={r.county}>
                    <span class="font-normal text-muted"> · {r.county}</span>
                  </Show>
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

export function SavedLocationsGrid(props: {
  readonly favorites: readonly LocationConfig[];
  readonly previews: ReadonlyMap<string, LocationPreviewItem>;
  readonly activeLocation: LocationConfig;
  readonly unit: TempUnit;
  readonly onSelectLocation: (location: LocationConfig) => void;
  readonly onToggleFavorite: (location: LocationConfig) => void;
  readonly onClose: () => void;
}) {
  return (
    <Show when={props.favorites.length > 0}>
      <div class="space-y-2">
        <div class="text-xs font-medium text-muted">Saved locations</div>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <For each={props.favorites}>
            {(fav) => {
              const active = () => fav.id === props.activeLocation.id;
              const preview = () => props.previews.get(fav.id);
              return (
                <div
                  class={[
                    "flex min-h-[52px] items-center justify-between gap-1 rounded-2xl pl-3.5 pr-1.5 transition",
                    active()
                      ? "bg-accent-soft text-accent-bright"
                      : "bg-surface-calm text-text hover:bg-surface-elevated",
                  ]}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!active()) props.onSelectLocation(fav);
                      props.onClose();
                    }}
                    class="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <div class="min-w-0">
                      <div class="truncate text-sm font-medium">
                        {fav.name}, {fav.state}
                      </div>
                      <Show when={preview()?.conditionLabel}>
                        {(cond) => <div class="truncate text-[11px] text-muted">{cond()}</div>}
                      </Show>
                    </div>
                    <Show when={preview() && preview()!.tempF !== null}>
                      <div class="flex shrink-0 items-center gap-1.5">
                        <WeatherIcon
                          code={preview()!.weatherCode}
                          isDay={preview()!.isDay}
                          class="h-5 w-5"
                        />
                        <span class="num font-display text-base font-semibold text-text">
                          {formatTemp(preview()!.tempF, props.unit)}
                        </span>
                      </div>
                    </Show>
                  </button>
                  <button
                    type="button"
                    onClick={() => props.onToggleFavorite(fav)}
                    aria-label={`Remove ${fav.name}, ${fav.state} from saved locations`}
                    title="Remove saved location"
                    class="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-amber-bright transition hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-9 sm:w-9"
                  >
                    <Star class="h-3.5 w-3.5 fill-current" />
                  </button>
                </div>
              );
            }}
          </For>
        </div>
      </div>
    </Show>
  );
}

export function ActiveWeatherShowcase(props: {
  readonly items: readonly ShowcaseCityPayload[];
  readonly activeId: string;
  readonly unit: TempUnit;
  readonly onPick: (location: LocationConfig) => void;
}) {
  return (
    <div class="space-y-2">
      <div class="text-xs font-medium text-muted">Active US weather</div>
      <div class="grid grid-cols-2 gap-2">
        <For each={props.items}>
          {(item) => {
            const active = () => item.location.id === props.activeId;
            return (
              <button
                type="button"
                onClick={() => props.onPick(item.location)}
                class={[
                  "flex min-h-[54px] cursor-pointer items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                  active()
                    ? "bg-accent-soft text-accent-bright"
                    : "bg-surface-calm text-text hover:bg-surface-elevated",
                ]}
              >
                <div class="min-w-0">
                  <div class="truncate text-xs font-semibold">
                    {item.location.name}, {item.location.state}
                  </div>
                  <div class="truncate text-[11px] text-muted">
                    {item.preview.highlight ?? (item.preview.conditionLabel || "Live US radar")}
                  </div>
                </div>
                <Show when={item.preview.tempF !== null}>
                  <div class="flex shrink-0 items-center gap-1">
                    <WeatherIcon
                      code={item.preview.weatherCode}
                      isDay={item.preview.isDay}
                      class="h-5 w-5"
                    />
                    <span class="num font-display text-sm font-semibold text-text">
                      {formatTemp(item.preview.tempF, props.unit)}
                    </span>
                  </div>
                </Show>
              </button>
            );
          }}
        </For>
      </div>
    </div>
  );
}
