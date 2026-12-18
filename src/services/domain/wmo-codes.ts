/**
 * Pure WMO weather interpretation code (WMO 4677) lookup for Open-Meteo
 * daily and hourly weather_code fields.
 */

export type WeatherCategory =
  | "sunny"
  | "partly-cloudy"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "freezing"
  | "snow"
  | "storm"
  | "unknown";

export interface WeatherConditionInfo {
  readonly code: number | null;
  readonly label: string;
  readonly shortLabel: string;
  readonly category: WeatherCategory;
}

const WMO_MAP: Record<number, Omit<WeatherConditionInfo, "code">> = {
  0: { label: "Clear Sky", shortLabel: "Sunny", category: "sunny" },
  1: { label: "Mainly Clear", shortLabel: "Mostly Sunny", category: "sunny" },
  2: { label: "Partly Cloudy", shortLabel: "Partly Cloudy", category: "partly-cloudy" },
  3: { label: "Overcast", shortLabel: "Cloudy", category: "cloudy" },
  45: { label: "Fog", shortLabel: "Fog", category: "fog" },
  48: { label: "Freezing Fog", shortLabel: "Freezing Fog", category: "fog" },
  51: { label: "Light Drizzle", shortLabel: "Drizzle", category: "drizzle" },
  53: { label: "Moderate Drizzle", shortLabel: "Drizzle", category: "drizzle" },
  55: { label: "Dense Drizzle", shortLabel: "Heavy Drizzle", category: "drizzle" },
  56: { label: "Light Freezing Drizzle", shortLabel: "Freezing Drizzle", category: "freezing" },
  57: { label: "Dense Freezing Drizzle", shortLabel: "Freezing Drizzle", category: "freezing" },
  61: { label: "Light Rain", shortLabel: "Light Rain", category: "rain" },
  63: { label: "Moderate Rain", shortLabel: "Rain", category: "rain" },
  65: { label: "Heavy Rain", shortLabel: "Heavy Rain", category: "rain" },
  66: { label: "Light Freezing Rain", shortLabel: "Freezing Rain", category: "freezing" },
  67: { label: "Heavy Freezing Rain", shortLabel: "Freezing Rain", category: "freezing" },
  71: { label: "Light Snow", shortLabel: "Light Snow", category: "snow" },
  73: { label: "Moderate Snow", shortLabel: "Snow", category: "snow" },
  75: { label: "Heavy Snow", shortLabel: "Heavy Snow", category: "snow" },
  77: { label: "Snow Grains", shortLabel: "Snow Grains", category: "snow" },
  80: { label: "Light Rain Showers", shortLabel: "Showers", category: "rain" },
  81: { label: "Moderate Rain Showers", shortLabel: "Showers", category: "rain" },
  82: { label: "Heavy Rain Showers", shortLabel: "Heavy Showers", category: "rain" },
  85: { label: "Light Snow Showers", shortLabel: "Snow Showers", category: "snow" },
  86: { label: "Heavy Snow Showers", shortLabel: "Snow Showers", category: "snow" },
  95: { label: "Thunderstorm", shortLabel: "Storms", category: "storm" },
  96: { label: "Thunderstorm with Hail", shortLabel: "Severe Storm", category: "storm" },
  99: { label: "Heavy Thunderstorm with Hail", shortLabel: "Severe Storm", category: "storm" },
};

export function describeWmoCode(
  code: number | null | undefined,
  isDay = true
): WeatherConditionInfo {
  if (code === null || code === undefined || Number.isNaN(code)) {
    return {
      code: null,
      label: "Unavailable",
      shortLabel: "—",
      category: "unknown",
    };
  }

  const entry = WMO_MAP[Math.round(code)];
  if (!entry) {
    return {
      code,
      label: "Mixed Conditions",
      shortLabel: "Mixed",
      category: "unknown",
    };
  }

  // Adjust clear/sunny wording cleanly for nighttime hourly points
  if (!isDay && (code === 0 || code === 1)) {
    return {
      code,
      label: code === 0 ? "Clear Night" : "Mostly Clear",
      shortLabel: code === 0 ? "Clear" : "Mostly Clear",
      category: "sunny",
    };
  }

  return {
    code,
    ...entry,
  };
}
