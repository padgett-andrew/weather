import { z } from "zod";
import { isNearMinneapolis, MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import type { DailyClimateNormalsAndRecords } from "@/lib/types/weather";
import { ProviderError } from "@/providers/http";
import { extractDailyRecords, parseAcisNumber } from "@/services/domain/climate-context";
import { haversineMiles } from "@/services/domain/convective-format";

const ACIS_STNDATA_URL = "https://data.rcc-acis.org/StnData";
const ACIS_STNMETA_URL = "https://data.rcc-acis.org/StnMeta";
const MSP_THREADEX_SID = "MSPthr";

const acisResponseSchema = z.object({
  meta: z
    .object({
      name: z.string().optional(),
    })
    .optional(),
  data: z.array(z.tuple([z.string(), z.string(), z.string()])).optional(),
  error: z.string().optional(),
});

const acisMetaResponseSchema = z.object({
  meta: z
    .array(
      z.object({
        name: z.string().optional(),
        sids: z.array(z.string()).optional(),
        ll: z.tuple([z.number(), z.number()]).optional(),
      })
    )
    .optional(),
});

async function postAcis<T>(
  url: string,
  params: Record<string, unknown>,
  schema: z.ZodType<T>
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(7000),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    throw new ProviderError("acis", `ACIS request failed: ${msg}`);
  }

  if (!res.ok) {
    throw new ProviderError("acis", `ACIS HTTP ${res.status}`, res.status);
  }

  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    throw new ProviderError("acis", "Invalid ACIS JSON payload", res.status);
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ProviderError("acis", "Invalid ACIS response schema", res.status);
  }
  return parsed.data;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Computes the last valid prior-year calendar date for ACIS same-day record queries.
 * On Feb 29 (leap day), steps back to the most recent prior leap year (e.g. 2028 -> 2024-02-29)
 * so ACIS never receives an invalid non-leap date like 2027-02-29.
 */
export function resolveAcisRecordEndDate(year: number, monthDay: string): string {
  let endYear = year - 1;
  if (monthDay === "02-29") {
    while (endYear >= 1872 && !isLeapYear(endYear)) {
      endYear -= 1;
    }
  }
  return `${endYear}-${monthDay}`;
}

export function getLocalDateForTimezone(
  timezone = "America/Chicago",
  now = new Date()
): {
  isoDate: string;
  monthDay: string;
  year: number;
  dateLabel: string;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === "year")?.value ?? "2026");
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";

  const dateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
  }).format(now);

  return {
    isoDate: `${year}-${month}-${day}`,
    monthDay: `${month}-${day}`,
    year,
    dateLabel,
  };
}

async function resolveAcisStationId(
  lat: number,
  lon: number,
  primaryStationId?: string
): Promise<{ sid: string; fallbackName: string } | null> {
  if (isNearMinneapolis(lat, lon)) {
    return { sid: MSP_THREADEX_SID, fallbackName: "Minneapolis–St. Paul (ThreadEx)" };
  }

  // Try finding the nearest ThreadEx station first (longest climate record), else fallback to primary ICAO
  try {
    const bbox = `${(lon - 0.5).toFixed(2)},${(lat - 0.5).toFixed(2)},${(lon + 0.5).toFixed(2)},${(lat + 0.5).toFixed(2)}`;
    const metaRes = await postAcis(
      ACIS_STNMETA_URL,
      { bbox, elems: "maxt,mint", meta: "name,sids,ll" },
      acisMetaResponseSchema
    );
    const list = [...(metaRes.meta ?? [])].sort((a, b) => {
      const distA = a.ll ? haversineMiles(lat, lon, a.ll[1], a.ll[0]) : Number.POSITIVE_INFINITY;
      const distB = b.ll ? haversineMiles(lat, lon, b.ll[1], b.ll[0]) : Number.POSITIVE_INFINITY;
      return distA - distB;
    });
    for (const st of list) {
      const thr = st.sids?.find((s) => s.endsWith(" 9") || s.includes("thr"));
      const sid = thr?.split(" ")[0];
      if (thr && sid) {
        return { sid, fallbackName: st.name ?? thr };
      }
    }
    if (primaryStationId) {
      return { sid: primaryStationId, fallbackName: primaryStationId };
    }
    const firstSid = list[0]?.sids?.[0]?.split(" ")[0];
    if (firstSid) {
      return { sid: firstSid, fallbackName: list[0]?.name ?? firstSid };
    }
  } catch {
    if (primaryStationId) {
      return { sid: primaryStationId, fallbackName: primaryStationId };
    }
  }

  return null;
}

export async function fetchDailyClimateForLocation(
  options: { lat?: number; lon?: number; timezone?: string; stationId?: string; now?: Date } = {}
): Promise<{
  climate: DailyClimateNormalsAndRecords;
  degradedSources: string[];
  fetchedAt: string;
}> {
  const now = options.now ?? new Date();
  const lat = options.lat ?? MINNEAPOLIS_LOCATION.lat;
  const lon = options.lon ?? MINNEAPOLIS_LOCATION.lon;
  const timezone = options.timezone ?? MINNEAPOLIS_LOCATION.timezone;
  const fetchedAt = now.toISOString();
  const { isoDate, monthDay, year, dateLabel } = getLocalDateForTimezone(timezone, now);
  const degradedSources: string[] = [];

  const resolved = await resolveAcisStationId(lat, lon, options.stationId);
  if (!resolved) {
    degradedSources.push("ACIS Climate Station (unavailable)");
    return {
      climate: {
        stationId: "",
        stationName: "",
        dateLabel,
        isoDate,
        normalHighF: null,
        normalLowF: null,
        recordHighF: null,
        recordHighYear: null,
        recordLowF: null,
        recordLowYear: null,
        periodStartYear: null,
      },
      degradedSources,
      fetchedAt,
    };
  }

  const { sid, fallbackName } = resolved;

  const [normalsRes, recordsRes] = await Promise.allSettled([
    postAcis(
      ACIS_STNDATA_URL,
      {
        sid,
        date: isoDate,
        elems: [
          { name: "maxt", normal: "1" },
          { name: "mint", normal: "1" },
        ],
      },
      acisResponseSchema
    ),
    postAcis(
      ACIS_STNDATA_URL,
      {
        sid,
        sdate: `1872-${monthDay}`,
        edate: resolveAcisRecordEndDate(year, monthDay),
        elems: [
          { name: "maxt", interval: [1, 0, 0], duration: 1 },
          { name: "mint", interval: [1, 0, 0], duration: 1 },
        ],
      },
      acisResponseSchema
    ),
  ]);

  let normalHighF: number | null = null;
  let normalLowF: number | null = null;
  let stationName = fallbackName;

  if (normalsRes.status === "fulfilled" && !normalsRes.value.error) {
    if (normalsRes.value.meta?.name) {
      stationName = normalsRes.value.meta.name;
    }
    const row = normalsRes.value.data?.[0];
    if (row) {
      normalHighF = parseAcisNumber(row[1]);
      normalLowF = parseAcisNumber(row[2]);
    }
  } else {
    degradedSources.push("ACIS Daily Normals (unavailable)");
  }

  let recordHighF: number | null = null;
  let recordHighYear: number | null = null;
  let recordLowF: number | null = null;
  let recordLowYear: number | null = null;
  let periodStartYear: number | null = null;

  if (recordsRes.status === "fulfilled" && !recordsRes.value.error && recordsRes.value.data) {
    const rec = extractDailyRecords(recordsRes.value.data);
    recordHighF = rec.recordHighF;
    recordHighYear = rec.recordHighYear;
    recordLowF = rec.recordLowF;
    recordLowYear = rec.recordLowYear;
    periodStartYear = rec.periodStartYear;
  } else {
    degradedSources.push("ACIS Daily Records (unavailable)");
  }

  return {
    climate: {
      stationId: sid,
      stationName,
      dateLabel,
      isoDate,
      normalHighF,
      normalLowF,
      recordHighF,
      recordHighYear,
      recordLowF,
      recordLowYear,
      periodStartYear,
    },
    degradedSources,
    fetchedAt,
  };
}
