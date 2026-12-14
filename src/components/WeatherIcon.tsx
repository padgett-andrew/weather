"use client";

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
} from "lucide-react";
import { describeWmoCode, type WeatherCategory } from "@/services/wmo-codes";

interface WeatherIconProps {
  readonly code: number | null | undefined;
  readonly isDay?: boolean;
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

export function WeatherIcon({
  code,
  isDay = true,
  className = "h-4 w-4",
}: WeatherIconProps) {
  const info = describeWmoCode(code, isDay);
  const color =
    !isDay && info.category === "sunny"
      ? "text-violet-bright"
      : CATEGORY_COLORS[info.category];
  const combined = `${className} ${color} shrink-0`;

  switch (info.category) {
    case "sunny":
      return isDay ? (
        <Sun className={combined} aria-hidden="true" />
      ) : (
        <Moon className={combined} aria-hidden="true" />
      );
    case "partly-cloudy":
      return isDay ? (
        <CloudSun className={combined} aria-hidden="true" />
      ) : (
        <CloudMoon className={combined} aria-hidden="true" />
      );
    case "cloudy":
      return <Cloud className={combined} aria-hidden="true" />;
    case "fog":
      return <CloudFog className={combined} aria-hidden="true" />;
    case "drizzle":
      return <CloudDrizzle className={combined} aria-hidden="true" />;
    case "rain":
      return <CloudRain className={combined} aria-hidden="true" />;
    case "freezing":
      return <Snowflake className={combined} aria-hidden="true" />;
    case "snow":
      return <CloudSnow className={combined} aria-hidden="true" />;
    case "storm":
      return <CloudLightning className={combined} aria-hidden="true" />;
    default:
      return <HelpCircle className={combined} aria-hidden="true" />;
  }
}
