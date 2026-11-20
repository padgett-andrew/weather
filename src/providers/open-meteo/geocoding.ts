import { z } from "zod";
import { fetchJson } from "@/providers/http";

const geocodingResponseSchema = z.object({
  results: z
    .array(
      z.object({
        id: z.number(),
        name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
        admin1: z.string().optional(),
        admin2: z.string().optional(),
        country_code: z.string().optional(),
        timezone: z.string().optional(),
      })
    )
    .optional(),
});

export interface GeocodedLocation {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly county: string | null;
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
}

export async function searchUsLocations(
  query: string
): Promise<GeocodedLocation[]> {
  const params = new URLSearchParams({
    name: query.trim(),
    count: "6",
    language: "en",
    format: "json",
    countryCode: "US",
  });

  const url = `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`;
  const raw = await fetchJson("open-meteo:geocoding", url, { timeoutMs: 6000 });
  const parsed = geocodingResponseSchema.parse(raw);

  return (parsed.results ?? []).map((r) => ({
    id: String(r.id),
    name: r.name,
    state: r.admin1 ?? "US",
    county: r.admin2 ?? null,
    lat: Number(r.latitude.toFixed(4)),
    lon: Number(r.longitude.toFixed(4)),
    timezone: r.timezone ?? "America/Chicago",
  }));
}
