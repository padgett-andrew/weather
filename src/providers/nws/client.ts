import { z } from "zod";
import type { MetroStation } from "@/lib/config/locations";
import { fetchJson, getNwsUserAgent } from "@/providers/http";
import { parseAfd, type ParsedAfd } from "@/services/afd-parser";
import type { StationObservation } from "@/services/metro-spread";
import { cToF, kmhToMph, msToMph, paToHpa, round } from "@/services/units";

const quantitySchema = z
  .object({
    value: z.number().nullable().optional(),
    unitCode: z.string().optional(),
  })
  .optional();

const nwsObservationSchema = z.object({
  properties: z.object({
    timestamp: z.string().nullable().optional(),
    textDescription: z.string().nullable().optional(),
    temperature: quantitySchema,
    dewpoint: quantitySchema,
    windSpeed: quantitySchema,
    windGust: quantitySchema,
    windDirection: quantitySchema,
    barometricPressure: quantitySchema,
    seaLevelPressure: quantitySchema,
    visibility: quantitySchema,
  }),
});

const nwsAlertsSchema = z.object({
  features: z.array(
    z.object({
      id: z.string(),
      geometry: z.unknown().nullable().optional(),
      properties: z.object({
        event: z.string(),
        severity: z.string().nullable().optional(),
        certainty: z.string().nullable().optional(),
        urgency: z.string().nullable().optional(),
        headline: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        instruction: z.string().nullable().optional(),
        onset: z.string().nullable().optional(),
        expires: z.string().nullable().optional(),
        senderName: z.string().nullable().optional(),
      }),
    })
  ),
});

const nwsProductListSchema = z.object({
  "@graph": z.array(
    z.object({
      id: z.string(),
      issuanceTime: z.string().nullable().optional(),
      issuingOffice: z.string().optional(),
    })
  ),
});

const nwsProductDetailSchema = z.object({
  id: z.string(),
  issuanceTime: z.string().nullable().optional(),
  issuingOffice: z.string().optional(),
  productText: z.string(),
});

export interface ActiveAlert {
  readonly id: string;
  readonly event: string;
  readonly severity: string;
  readonly headline: string | null;
  readonly description: string | null;
  readonly instruction: string | null;
  readonly onset: string | null;
  readonly expires: string | null;
  readonly senderName: string | null;
  readonly geometry: unknown | null;
}

function nwsWindToMph(
  q: { value?: number | null; unitCode?: string } | undefined
): number | null {
  const val = q?.value;
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  if (q?.unitCode?.includes("m_s-1")) return msToMph(val);
  return kmhToMph(val);
}

function nwsHeaders(): Record<string, string> {
  return {
    "User-Agent": getNwsUserAgent(),
    Accept: "application/geo+json, application/ld+json, application/json",
  };
}

export async function fetchMetroObservations(
  stations: readonly MetroStation[]
): Promise<{
  observations: StationObservation[];
  degradedSources: string[];
}> {
  const degradedSources: string[] = [];

  const settled = await Promise.allSettled(
    stations.map(async (station) => {
      const url = `https://api.weather.gov/stations/${station.id}/observations/latest`;
      const raw = await fetchJson(`nws:${station.id}`, url, {
        timeoutMs: 7000,
        headers: nwsHeaders(),
      });
      const { properties: p } = nwsObservationSchema.parse(raw);

      const pressurePa =
        p.seaLevelPressure?.value ?? p.barometricPressure?.value ?? null;
      const visM = p.visibility?.value ?? null;

      const obs: StationObservation = {
        stationId: station.id,
        stationName: station.name,
        role: station.role,
        observedAt: p.timestamp ?? null,
        tempF: cToF(p.temperature?.value),
        dewpointF: cToF(p.dewpoint?.value),
        windMph: nwsWindToMph(p.windSpeed),
        windGustMph: nwsWindToMph(p.windGust),
        windDirDeg:
          typeof p.windDirection?.value === "number"
            ? Math.round(p.windDirection.value)
            : null,
        pressureHpa: paToHpa(pressurePa),
        visibilityMi:
          typeof visM === "number" ? round(visM / 1609.344, 1) : null,
        textDescription: p.textDescription?.trim() || null,
        status: "ok",
      };
      return obs;
    })
  );

  const observations: StationObservation[] = settled.map((result, idx) => {
    const station = stations[idx];
    if (result.status === "fulfilled") return result.value;
    const errMsg =
      result.reason instanceof Error ? result.reason.message : "unavailable";
    degradedSources.push(`NWS ${station.id} (${errMsg})`);
    return {
      stationId: station.id,
      stationName: station.name,
      role: station.role,
      observedAt: null,
      tempF: null,
      dewpointF: null,
      windMph: null,
      windGustMph: null,
      windDirDeg: null,
      pressureHpa: null,
      visibilityMi: null,
      textDescription: null,
      status: "degraded",
      error: errMsg,
    };
  });

  return { observations, degradedSources };
}

export async function fetchActiveAlerts(
  lat: number,
  lon: number
): Promise<ActiveAlert[]> {
  const url = `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`;
  const raw = await fetchJson("nws:alerts", url, {
    timeoutMs: 7000,
    headers: nwsHeaders(),
  });
  const parsed = nwsAlertsSchema.parse(raw);

  return parsed.features.map((f) => ({
    id: f.id,
    event: f.properties.event,
    severity: f.properties.severity ?? "Unknown",
    headline: f.properties.headline ?? null,
    description: f.properties.description ?? null,
    instruction: f.properties.instruction ?? null,
    onset: f.properties.onset ?? null,
    expires: f.properties.expires ?? null,
    senderName: f.properties.senderName ?? null,
    geometry: f.geometry ?? null,
  }));
}

export async function fetchLatestAfd(office: string): Promise<ParsedAfd> {
  const listUrl = `https://api.weather.gov/products/types/AFD/locations/${office}`;
  const listRaw = await fetchJson(`nws:afd-list:${office}`, listUrl, {
    timeoutMs: 7000,
    headers: nwsHeaders(),
  });
  const list = nwsProductListSchema.parse(listRaw);
  const latest = list["@graph"][0];
  if (!latest) {
    throw new Error(`No AFD products found for NWS office ${office}`);
  }

  const detailUrl = `https://api.weather.gov/products/${latest.id}`;
  const detailRaw = await fetchJson(`nws:afd:${latest.id}`, detailUrl, {
    timeoutMs: 7000,
    headers: nwsHeaders(),
  });
  const detail = nwsProductDetailSchema.parse(detailRaw);

  return parseAfd(detail.productText, {
    productId: detail.id,
    issuingOffice: detail.issuingOffice ?? office,
    issuedAt: detail.issuanceTime ?? latest.issuanceTime ?? null,
  });
}
