import { z } from "zod";
import type { RegionalSnowPoint, WpcStormDay } from "@/lib/types/dashboard";
import { fetchJson } from "@/providers/http";
import { cmToIn, mmToIn, round } from "@/services/domain/units";

const LAT_OFFSETS = [-3.5, -1.75, 0, 1.75, 3.5] as const;
const LON_OFFSETS = [-4.5, -2.25, 0, 2.25, 4.5] as const;

const numArrSchema = z.array(z.number().nullable()).optional();

const pointPayloadSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  daily: z
    .object({
      time: z.array(z.string()).optional(),
      snowfall_sum: numArrSchema,
      rain_sum: numArrSchema,
      precipitation_sum: numArrSchema,
    })
    .optional(),
});

const regionalGridResponseSchema = z.union([pointPayloadSchema, z.array(pointPayloadSchema)]);

export interface RegionalSnowGridResult {
  readonly points: readonly RegionalSnowPoint[];
  readonly peakSnowDay: WpcStormDay | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isConusCoords(lat: number, lon: number): boolean {
  return lat >= 24 && lat <= 50 && lon >= -126 && lon <= -66;
}

function sumNullable(arr: readonly (number | null)[] | undefined): number | null {
  if (!arr || arr.length === 0) return null;
  let sum = 0;
  let hasAny = false;
  for (const v of arr) {
    if (typeof v === "number" && Number.isFinite(v)) {
      sum += v;
      hasAny = true;
    }
  }
  return hasAny ? sum : null;
}

export async function fetchRegionalSnowGrid(
  lat: number,
  lon: number,
  timezone: string
): Promise<RegionalSnowGridResult> {
  const gridCoords: { lat: number; lon: number }[] = [];
  for (const dLat of LAT_OFFSETS) {
    for (const dLon of LON_OFFSETS) {
      gridCoords.push({
        lat: round(clamp(lat + dLat, -85, 85), 2),
        lon: round(clamp(lon + dLon, -179.9, 179.9), 2),
      });
    }
  }

  const params = new URLSearchParams({
    latitude: gridCoords.map((p) => p.lat.toFixed(2)).join(","),
    longitude: gridCoords.map((p) => p.lon.toFixed(2)).join(","),
    daily: "snowfall_sum,rain_sum,precipitation_sum",
    forecast_days: "4",
    timezone,
  });
  if (isConusCoords(lat, lon)) {
    params.set("models", "ncep_nbm_conus");
  }

  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  const raw = await fetchJson("open-meteo:regional-snow-grid", url, { timeoutMs: 9000 });
  const parsed = regionalGridResponseSchema.parse(raw);
  const rows = Array.isArray(parsed) ? parsed : [parsed];

  const daySnowTotals: [number, number, number] = [0, 0, 0];
  const points: RegionalSnowPoint[] = rows.map((row, idx) => {
    const reqCoord = gridCoords[idx];
    const snowArr = (row.daily?.snowfall_sum ?? []).slice(0, 4);
    const rainArr = (row.daily?.rain_sum ?? []).slice(0, 4);
    const precipArr = (row.daily?.precipitation_sum ?? []).slice(0, 4);
    const snowCm = sumNullable(snowArr);
    const rainMm = sumNullable(rainArr);
    const precipMm = sumNullable(precipArr);

    for (let dIdx = 0; dIdx < snowArr.length; dIdx++) {
      const val = snowArr[dIdx];
      if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) continue;
      // Day 0/1 -> storm day 1, Day 2 -> storm day 2, Day 3 -> storm day 3
      const bucket = dIdx <= 1 ? 0 : dIdx === 2 ? 1 : 2;
      daySnowTotals[bucket] += val;
    }

    return {
      lat: reqCoord ? reqCoord.lat : round(row.latitude, 2),
      lon: reqCoord ? reqCoord.lon : round(row.longitude, 2),
      label: null,
      snow96hIn: cmToIn(snowCm),
      rain96hIn: mmToIn(rainMm),
      precip96hIn: mmToIn(precipMm),
    };
  });

  let peakSnowDay: WpcStormDay | null = null;
  let bestSnow = 0;
  for (let i = 0; i < 3; i++) {
    if (daySnowTotals[i]! > bestSnow) {
      bestSnow = daySnowTotals[i]!;
      peakSnowDay = (i + 1) as WpcStormDay;
    }
  }

  return { points, peakSnowDay };
}
