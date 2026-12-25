import { z } from "zod";
import type { AirQualitySummary, SemanticTone } from "@/lib/types/weather";
import { fetchJson } from "@/providers/http";
import { round } from "@/services/domain/units";

const airQualityResponseSchema = z.object({
  current: z
    .object({
      us_aqi: z.number().nullable().optional(),
      pm2_5: z.number().nullable().optional(),
      ozone: z.number().nullable().optional(),
    })
    .optional(),
});

function classifyUsAqi(aqi: number): { readonly category: string; readonly tone: SemanticTone } {
  if (aqi <= 50) return { category: "Good", tone: "sage" };
  if (aqi <= 100) return { category: "Moderate", tone: "amber" };
  if (aqi <= 150) return { category: "Sensitive", tone: "amber" };
  if (aqi <= 200) return { category: "Unhealthy", tone: "rose" };
  if (aqi <= 300) return { category: "Very Unhealthy", tone: "violet" };
  return { category: "Hazardous", tone: "rose" };
}

/**
 * Fetches current US AQI, PM2.5, and ozone from Open-Meteo's global Air Quality API.
 * Degrades cleanly to `null` so an AQI blip never interrupts core forecast delivery.
 */
export async function fetchOpenMeteoAirQuality(
  lat: number,
  lon: number,
  timezone: string
): Promise<AirQualitySummary | null> {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: "us_aqi,pm2_5,ozone",
    timezone,
  });
  const url = `https://air-quality-api.open-meteo.com/v1/air-quality?${params.toString()}`;

  try {
    const raw = await fetchJson("open-meteo:air-quality", url, {
      timeoutMs: 4500,
      retries: 0,
    });
    const parsed = airQualityResponseSchema.parse(raw);
    const cur = parsed.current;
    const rawAqi = cur?.us_aqi;
    if (typeof rawAqi !== "number" || !Number.isFinite(rawAqi)) return null;

    const usAqi = Math.max(0, Math.round(rawAqi));
    const { category, tone } = classifyUsAqi(usAqi);
    const pm25 =
      typeof cur?.pm2_5 === "number" && Number.isFinite(cur.pm2_5) ? round(cur.pm2_5, 1) : null;
    const ozone =
      typeof cur?.ozone === "number" && Number.isFinite(cur.ozone) ? Math.round(cur.ozone) : null;

    return { usAqi, category, tone, pm25, ozone };
  } catch {
    return null;
  }
}
