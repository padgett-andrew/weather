import { z } from "zod";
import type { GeocodedLocation } from "@/lib/types/weather";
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

const US_STATE_BY_ABBR: Readonly<Record<string, string>> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  PR: "Puerto Rico",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

const US_STATE_BY_NAME: ReadonlyMap<string, string> = new Map(
  Object.values(US_STATE_BY_ABBR).map((name) => [name.toLowerCase(), name])
);

function resolveUsState(raw: string): string | null {
  const cleaned = raw.trim().replace(/\.+$/, "");
  if (!cleaned) return null;
  const abbr = US_STATE_BY_ABBR[cleaned.toUpperCase()];
  if (abbr) return abbr;
  return US_STATE_BY_NAME.get(cleaned.toLowerCase()) ?? null;
}

export function parseCityStateQuery(rawQuery: string): {
  readonly cityQuery: string;
  readonly stateFilter: string | null;
} {
  const trimmed = rawQuery.trim().replace(/\s+/g, " ");
  const commaIdx = trimmed.indexOf(",");
  if (commaIdx > 0) {
    const cityPart = trimmed.slice(0, commaIdx).trim();
    const rest = trimmed.slice(commaIdx + 1).trim();
    const statePart = rest.split(",")[0]?.trim() ?? "";
    const state = resolveUsState(statePart);
    if (cityPart.length >= 2 && state) {
      return { cityQuery: cityPart, stateFilter: state };
    }
  }

  const spaceMatch = /^(.+?)\s+([A-Za-z]{2})$/.exec(trimmed);
  if (spaceMatch) {
    const cityPart = spaceMatch[1]?.trim() ?? "";
    const state = resolveUsState(spaceMatch[2] ?? "");
    if (cityPart.length >= 2 && state) {
      return { cityQuery: cityPart, stateFilter: state };
    }
  }

  return { cityQuery: trimmed, stateFilter: null };
}

export async function searchUsLocations(query: string): Promise<GeocodedLocation[]> {
  const { cityQuery, stateFilter } = parseCityStateQuery(query);
  const params = new URLSearchParams({
    name: cityQuery,
    count: stateFilter ? "15" : "6",
    language: "en",
    format: "json",
    countryCode: "US",
  });

  const url = `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`;
  const raw = await fetchJson("open-meteo:geocoding", url, { timeoutMs: 6000 });
  const parsed = geocodingResponseSchema.parse(raw);

  const mapped = (parsed.results ?? []).map((r) => ({
    id: String(r.id),
    name: r.name,
    state: r.admin1 ?? "US",
    county: r.admin2 ?? null,
    lat: Number(r.latitude.toFixed(4)),
    lon: Number(r.longitude.toFixed(4)),
    timezone: r.timezone ?? "America/Chicago",
  }));

  if (!stateFilter) return mapped.slice(0, 6);
  const target = stateFilter.toLowerCase();
  return mapped.filter((r) => r.state.toLowerCase() === target).slice(0, 6);
}
