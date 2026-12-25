import { Match, Switch } from "solid-js";
import { describeWmoCode } from "@/services/domain/wmo-codes";

interface WeatherIconProps {
  readonly code: number | null | undefined;
  readonly isDay?: boolean;
  readonly class?: string;
}

const CLOUD_PATH =
  "M14.5 34.5h19.2a6.8 6.8 0 0 0 1.2-13.48A9.8 9.8 0 0 0 16.4 18.6a7.8 7.8 0 0 0-1.9 15.9Z";
const CLOUD_HIGH_PATH =
  "M13 30h21.5a6.4 6.4 0 0 0 1.1-12.7A9.6 9.6 0 0 0 17.2 14.6a7.4 7.4 0 0 0-4.2 15.4Z";

function SunGlyph(props: { readonly class: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <circle cx="24" cy="24" r="18" fill="var(--pd-color-amber-bright)" opacity="0.16" />
      <circle cx="24" cy="24" r="13" fill="var(--pd-color-amber-solid)" opacity="0.28" />
      <circle cx="24" cy="24" r="9.5" fill="var(--pd-color-amber-bright)" />
      <g stroke="var(--pd-color-amber-bright)" stroke-width="2.2" stroke-linecap="round">
        <line x1="24" y1="5" x2="24" y2="9.2" />
        <line x1="24" y1="38.8" x2="24" y2="43" />
        <line x1="5" y1="24" x2="9.2" y2="24" />
        <line x1="38.8" y1="24" x2="43" y2="24" />
        <line x1="10.6" y1="10.6" x2="13.5" y2="13.5" />
        <line x1="34.5" y1="34.5" x2="37.4" y2="37.4" />
        <line x1="37.4" y1="10.6" x2="34.5" y2="13.5" />
        <line x1="13.5" y1="34.5" x2="10.6" y2="37.4" />
      </g>
    </svg>
  );
}

function MoonGlyph(props: { readonly class: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <circle cx="24" cy="24" r="17" fill="var(--pd-color-violet-bright)" opacity="0.14" />
      <path
        d="M33.2 29.4A12.5 12.5 0 0 1 18.6 14.8a12.5 12.5 0 1 0 14.6 14.6Z"
        fill="var(--pd-color-violet-bright)"
      />
      <circle cx="33" cy="14" r="1.6" fill="var(--pd-color-amber-bright)" />
      <circle cx="37.5" cy="19.5" r="1.1" fill="var(--pd-color-cerulean-bright)" opacity="0.85" />
    </svg>
  );
}

function PartlyCloudyDayGlyph(props: { readonly class: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <circle cx="31" cy="17" r="12" fill="var(--pd-color-amber-bright)" opacity="0.18" />
      <circle cx="31" cy="17" r="7.5" fill="var(--pd-color-amber-bright)" />
      <path d={CLOUD_PATH} fill="var(--pd-color-text)" opacity="0.92" />
      <path d={CLOUD_PATH} fill="var(--pd-color-cerulean-bright)" opacity="0.16" />
    </svg>
  );
}

function PartlyCloudyNightGlyph(props: { readonly class: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <circle cx="31" cy="17" r="11" fill="var(--pd-color-violet-bright)" opacity="0.16" />
      <path
        d="M37.4 20.6a7.8 7.8 0 0 1-9.2-9.2 7.8 7.8 0 1 0 9.2 9.2Z"
        fill="var(--pd-color-violet-bright)"
      />
      <path d={CLOUD_PATH} fill="var(--pd-color-text-secondary)" opacity="0.9" />
      <path d={CLOUD_PATH} fill="var(--pd-color-cerulean-bright)" opacity="0.14" />
    </svg>
  );
}

function CloudyGlyph(props: { readonly class: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <path
        d="M21 27.5h15a5.5 5.5 0 0 0 .8-10.94 8 8 0 0 0-15.1-1.9A6.2 6.2 0 0 0 21 27.5Z"
        fill="var(--pd-color-muted)"
        opacity="0.55"
      />
      <path d={CLOUD_PATH} fill="var(--pd-color-text-secondary)" opacity="0.92" />
    </svg>
  );
}

function FogGlyph(props: { readonly class: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <path d={CLOUD_HIGH_PATH} fill="var(--pd-color-text-secondary)" opacity="0.72" />
      <g stroke="var(--pd-color-muted)" stroke-width="2.6" stroke-linecap="round">
        <line x1="11" y1="35" x2="34" y2="35" opacity="0.85" />
        <line x1="15" y1="40.5" x2="37" y2="40.5" opacity="0.6" />
      </g>
    </svg>
  );
}

function RainGlyph(props: { readonly class: string; readonly light?: boolean }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <path d={CLOUD_HIGH_PATH} fill="var(--pd-color-text-secondary)" opacity="0.9" />
      <path d={CLOUD_HIGH_PATH} fill="var(--pd-color-cerulean-solid)" opacity="0.22" />
      <g
        stroke="var(--pd-color-cerulean-bright)"
        stroke-width={props.light ? "2.1" : "2.5"}
        stroke-linecap="round"
      >
        <line x1="17" y1="34" x2="15" y2={props.light ? "38.5" : "41"} />
        <line x1="25" y1="34.5" x2="23" y2={props.light ? "39" : "42"} />
        <line x1="33" y1="34" x2="31" y2={props.light ? "38.5" : "41"} />
      </g>
    </svg>
  );
}

function SnowGlyph(props: { readonly class: string; readonly freezing?: boolean }) {
  const flakeColor = () =>
    props.freezing ? "var(--pd-color-violet-bright)" : "var(--pd-color-teal-bright)";
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <path d={CLOUD_HIGH_PATH} fill="var(--pd-color-text)" opacity="0.88" />
      <path d={CLOUD_HIGH_PATH} fill={flakeColor()} opacity="0.22" />
      <g fill={flakeColor()}>
        <circle cx="16.5" cy="36" r="2.2" />
        <circle cx="24" cy="39.5" r="2.4" />
        <circle cx="31.5" cy="36" r="2.2" />
        <circle cx="20.5" cy="42.5" r="1.5" opacity="0.7" />
        <circle cx="28" cy="42.5" r="1.5" opacity="0.7" />
      </g>
    </svg>
  );
}

function StormGlyph(props: { readonly class: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" class={props.class}>
      <path d={CLOUD_HIGH_PATH} fill="var(--pd-color-text-secondary)" opacity="0.92" />
      <path d={CLOUD_HIGH_PATH} fill="var(--pd-color-violet-solid)" opacity="0.28" />
      <path
        d="M25.5 28.5 19.5 37h5.2l-2.4 7 9.2-10.2h-5.3l2.3-5.3Z"
        fill="var(--pd-color-amber-bright)"
      />
      <line
        x1="14.5"
        y1="34.5"
        x2="12.5"
        y2="40"
        stroke="var(--pd-color-cerulean-bright)"
        stroke-width="2.2"
        stroke-linecap="round"
      />
      <line
        x1="34.5"
        y1="34.5"
        x2="32.5"
        y2="40"
        stroke="var(--pd-color-cerulean-bright)"
        stroke-width="2.2"
        stroke-linecap="round"
      />
    </svg>
  );
}

/**
 * Bespoke multi-tone atmospheric SVG weather glyphs built purely from
 * `@apadgett/design` CSS custom properties so they harmonize across Warm Obsidian
 * and Warm Alabaster Linen themes.
 */
export function WeatherIcon(props: WeatherIconProps) {
  const isDay = () => props.isDay ?? true;
  const info = () => describeWmoCode(props.code, isDay());
  const cls = () => `${props.class ?? "h-5 w-5"} shrink-0`;

  return (
    <Switch fallback={<CloudyGlyph class={cls()} />}>
      <Match when={info().category === "sunny" && isDay()}>
        <SunGlyph class={cls()} />
      </Match>
      <Match when={info().category === "sunny" && !isDay()}>
        <MoonGlyph class={cls()} />
      </Match>
      <Match when={info().category === "partly-cloudy" && isDay()}>
        <PartlyCloudyDayGlyph class={cls()} />
      </Match>
      <Match when={info().category === "partly-cloudy" && !isDay()}>
        <PartlyCloudyNightGlyph class={cls()} />
      </Match>
      <Match when={info().category === "cloudy"}>
        <CloudyGlyph class={cls()} />
      </Match>
      <Match when={info().category === "fog"}>
        <FogGlyph class={cls()} />
      </Match>
      <Match when={info().category === "drizzle"}>
        <RainGlyph class={cls()} light />
      </Match>
      <Match when={info().category === "rain"}>
        <RainGlyph class={cls()} />
      </Match>
      <Match when={info().category === "freezing"}>
        <SnowGlyph class={cls()} freezing />
      </Match>
      <Match when={info().category === "snow"}>
        <SnowGlyph class={cls()} />
      </Match>
      <Match when={info().category === "storm"}>
        <StormGlyph class={cls()} />
      </Match>
    </Switch>
  );
}

/** Atmospheric horizon + sun-cloud brand emblem matching `/icon.svg`. */
export function WeatherBrandMark(props: { readonly class?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      class={props.class ?? "h-7 w-7 shrink-0"}
    >
      <rect width="36" height="36" rx="10" fill="var(--pd-color-accent-solid)" opacity="0.22" />
      <rect
        x="0.75"
        y="0.75"
        width="34.5"
        height="34.5"
        rx="9.25"
        stroke="var(--pd-color-accent-bright)"
        stroke-opacity="0.35"
        stroke-width="1.2"
      />
      <circle cx="22.5" cy="13.5" r="5.4" fill="var(--pd-color-amber-bright)" />
      <path
        d="M11 25.5h13.8a4.2 4.2 0 0 0 .8-8.32 6.5 6.5 0 0 0-12.2-1.8 5.2 5.2 0 0 0-2.4 10.12Z"
        fill="var(--pd-color-text)"
      />
      <path
        d="M8.5 29.8c3.2-.9 6.3-.9 9.5 0s6.3.9 9.5 0"
        stroke="var(--pd-color-accent-bright)"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-opacity="0.85"
      />
    </svg>
  );
}
