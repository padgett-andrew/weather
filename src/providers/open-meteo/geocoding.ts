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
        country: z.string().optional(),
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

const US_STATE_NAMES_DESC: readonly (readonly [string, string])[] = [
  ...US_STATE_BY_NAME.entries(),
].sort((a, b) => b[0].length - a[0].length);

const STATE_ADMIN1_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "district of columbia": ["district of columbia", "washington, d.c.", "washington, dc"],
};

function resolveUsState(raw: string): string | null {
  const cleaned = raw.trim().replace(/\.+$/, "");
  if (!cleaned) return null;
  const compactAbbr = cleaned.replace(/\./g, "").toUpperCase();
  const abbr = US_STATE_BY_ABBR[compactAbbr];
  if (abbr) return abbr;
  return US_STATE_BY_NAME.get(cleaned.toLowerCase()) ?? null;
}

function matchesStateFilter(admin1: string, stateFilter: string): boolean {
  const actual = admin1.trim().toLowerCase();
  const target = stateFilter.trim().toLowerCase();
  if (actual === target) return true;
  const aliases = STATE_ADMIN1_ALIASES[target];
  return aliases ? aliases.includes(actual) : false;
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

  const spaceAbbrMatch = /^(.+?)\s+([A-Za-z]\.?[A-Za-z]\.?)$/.exec(trimmed);
  if (spaceAbbrMatch) {
    const cityPart = spaceAbbrMatch[1]?.trim() ?? "";
    const state = resolveUsState(spaceAbbrMatch[2] ?? "");
    if (cityPart.length >= 2 && state) {
      return { cityQuery: cityPart, stateFilter: state };
    }
  }

  const lower = trimmed.toLowerCase();
  for (const [lowerName, canonical] of US_STATE_NAMES_DESC) {
    if (lower.endsWith(` ${lowerName}`)) {
      const cityPart = trimmed.slice(0, trimmed.length - lowerName.length - 1).trim();
      if (cityPart.length >= 2) {
        return { cityQuery: cityPart, stateFilter: canonical };
      }
    }
  }

  return { cityQuery: trimmed, stateFilter: null };
}

type RawGeocodingEntry = NonNullable<z.infer<typeof geocodingResponseSchema>["results"]>[number];

function mapGeocodingResult(r: RawGeocodingEntry): GeocodedLocation {
  const code = r.country_code?.toUpperCase();
  const isPrResult = code === "PR";
  const isUsResult = code === "US" || isPrResult;

  let county: string | null;
  if (isPrResult) {
    county = r.admin1 && r.admin1 !== r.name ? r.admin1 : (r.admin2 ?? null);
  } else if (isUsResult) {
    county = r.admin2 ?? null;
  } else {
    county = r.admin1 && r.admin1 !== r.name ? r.admin1 : null;
  }

  const state = isPrResult
    ? "Puerto Rico"
    : isUsResult
      ? (r.admin1 ?? "US")
      : (r.country ?? r.admin1 ?? code ?? "Intl");

  return {
    id: String(r.id),
    name: r.name,
    state,
    county,
    countryCode: code,
    country: r.country,
    lat: Number(r.latitude.toFixed(4)),
    lon: Number(r.longitude.toFixed(4)),
    timezone: r.timezone ?? "UTC",
  };
}

export async function searchLocations(query: string): Promise<GeocodedLocation[]> {
  const { cityQuery, stateFilter } = parseCityStateQuery(query);
  const isPuertoRico = stateFilter === "Puerto Rico";
  const params = new URLSearchParams({
    name: cityQuery,
    count: stateFilter ? "50" : "10",
    language: "en",
    format: "json",
  });
  if (stateFilter) {
    params.set("countryCode", isPuertoRico ? "PR" : "US");
  }

  const url = `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`;
  const raw = await fetchJson("open-meteo:geocoding", url, { timeoutMs: 6000 });
  const parsed = geocodingResponseSchema.parse(raw);

  const mapped = (parsed.results ?? []).map(mapGeocodingResult);
  if (stateFilter) {
    return mapped.filter((r) => matchesStateFilter(r.state, stateFilter)).slice(0, 6);
  }
  const us = mapped.filter((r) => r.countryCode === "US" || r.countryCode === "PR");
  const intl = mapped.filter((r) => r.countryCode !== "US" && r.countryCode !== "PR");
  return [...us.slice(0, 4), ...intl].slice(0, 6);
}
