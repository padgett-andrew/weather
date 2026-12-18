import { Match, Switch } from "solid-js";
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  HelpCircle,
  Moon,
  Snowflake,
  Sun,
} from "@/components/ui/Icons";
import { describeWmoCode, type WeatherCategory } from "@/services/domain/wmo-codes";

interface WeatherIconProps {
  readonly code: number | null | undefined;
  readonly isDay?: boolean;
  readonly class?: string;
  readonly className?: string;
}

const CATEGORY_COLORS: Record<WeatherCategory, string> = {
  sunny: "text-amber-bright",
  "partly-cloudy": "text-amber",
  cloudy: "text-text-secondary",
  fog: "text-muted",
  drizzle: "text-accent-bright",
  rain: "text-accent",
  freezing: "text-violet-bright",
  snow: "text-teal-bright",
  storm: "text-rose-bright",
  unknown: "text-muted",
};

export function WeatherIcon(props: WeatherIconProps) {
  const isDay = () => props.isDay ?? true;
  const info = () => describeWmoCode(props.code, isDay());
  const color = () =>
    !isDay() && info().category === "sunny"
      ? "text-violet-bright"
      : CATEGORY_COLORS[info().category];
  const combined = () => `${props.class ?? props.className ?? "h-4 w-4"} ${color()} shrink-0`;

  return (
    <Switch fallback={<HelpCircle class={combined()} />}>
      <Match when={info().category === "sunny" && isDay()}>
        <Sun class={combined()} />
      </Match>
      <Match when={info().category === "sunny" && !isDay()}>
        <Moon class={combined()} />
      </Match>
      <Match when={info().category === "partly-cloudy" && isDay()}>
        <CloudSun class={combined()} />
      </Match>
      <Match when={info().category === "partly-cloudy" && !isDay()}>
        <CloudMoon class={combined()} />
      </Match>
      <Match when={info().category === "cloudy"}>
        <Cloud class={combined()} />
      </Match>
      <Match when={info().category === "fog"}>
        <CloudFog class={combined()} />
      </Match>
      <Match when={info().category === "drizzle"}>
        <CloudDrizzle class={combined()} />
      </Match>
      <Match when={info().category === "rain"}>
        <CloudRain class={combined()} />
      </Match>
      <Match when={info().category === "freezing"}>
        <Snowflake class={combined()} />
      </Match>
      <Match when={info().category === "snow"}>
        <CloudSnow class={combined()} />
      </Match>
      <Match when={info().category === "storm"}>
        <CloudLightning class={combined()} />
      </Match>
    </Switch>
  );
}
