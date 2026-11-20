import { z } from "zod";
import {
  MINNEAPOLIS_LOCATION,
  type LocationConfig,
  type MetroStation,
} from "@/lib/config/locations";
import { fetchJson, getNwsUserAgent } from "@/providers/http";

const nwsPointsSchema = z.object({
  properties: z.object({
    cwa: z.string(),
    gridX: z.number(),
    gridY: z.number(),
    radarStation: z.string().optional(),
    timeZone: z.string().optional(),
    observationStations: z.string().url().optional(),
    relativeLocation: z
      .object({
        properties: z.object({
          city: z.string().optional(),
          state: z.string().optional(),
        }),
      })
      .optional(),
  }),
});

const nwsStationsListSchema = z.object({
  features: z.array(
    z.object({
      geometry: z
        .object({
          coordinates: z.tuple([z.number(), z.number()]),
        })
        .optional(),
      properties: z.object({
        stationIdentifier: z.string(),
        name: z.string().optional(),
      }),
    })
  ),
});

function nwsHeaders(): Record<string, string> {
  return {
    "User-Agent": getNwsUserAgent(),
    Accept: "application/geo+json, application/ld+json, application/json",
  };
}

function isNearMinneapolis(lat: number, lon: number): boolean {
  return (
    Math.abs(lat - MINNEAPOLIS_LOCATION.lat) < 0.03 &&
    Math.abs(lon - MINNEAPOLIS_LOCATION.lon) < 0.03
  );
}

/**
 * Resolves any US lat/lon into a full LocationConfig using NWS /points and
 * nearest observation stations. Returns the curated Minneapolis config when
 * coordinates match Minneapolis.
 */
export async function resolveNwsLocation(
  lat: number,
  lon: number,
  overrideName?: string,
  overrideState?: string
): Promise<LocationConfig> {
  if (isNearMinneapolis(lat, lon) && !overrideName) {
    return MINNEAPOLIS_LOCATION;
  }

  const pointsUrl = `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`;
  const rawPoints = await fetchJson("nws:points", pointsUrl, {
    timeoutMs: 7000,
    headers: nwsHeaders(),
  });
  const { properties: p } = nwsPointsSchema.parse(rawPoints);

  const name =
    overrideName?.trim() ||
    p.relativeLocation?.properties.city ||
    `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
  const state =
    overrideState?.trim() || p.relativeLocation?.properties.state || "US";
  const slug = `${name}-${state}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  let stations: MetroStation[] = [];
  if (
    p.observationStations &&
    p.observationStations.startsWith("https://api.weather.gov/")
  ) {
    try {
      const rawStations = await fetchJson(
        "nws:stations",
        `${p.observationStations}?limit=6`,
        {
          timeoutMs: 7000,
          headers: nwsHeaders(),
        }
      );
      const parsedStations = nwsStationsListSchema.parse(rawStations);
      stations = parsedStations.features
        .filter((f) => /^[A-Z0-9]{4}$/.test(f.properties.stationIdentifier))
        .slice(0, 4)
        .map((f, idx) => ({
          id: f.properties.stationIdentifier,
          name: f.properties.name ?? f.properties.stationIdentifier,
          role: idx === 0 ? "primary" : "reliever",
          lat: f.geometry?.coordinates[1] ?? lat,
          lon: f.geometry?.coordinates[0] ?? lon,
        }));
    } catch {
      // Partial failure: stations list stays empty and UI degrades cleanly
    }
  }

  return {
    id: `${slug}-${lat.toFixed(2)}-${lon.toFixed(2)}`,
    name,
    state,
    lat: Number(lat.toFixed(4)),
    lon: Number(lon.toFixed(4)),
    timezone: p.timeZone || "America/Chicago",
    nwsOffice: p.cwa,
    nwsGridX: p.gridX,
    nwsGridY: p.gridY,
    nexradSite: p.radarStation || `K${p.cwa}`,
    stations,
  };
}
