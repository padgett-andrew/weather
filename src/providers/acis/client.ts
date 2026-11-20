import { z } from "zod";
import { ProviderError } from "@/providers/http";
import {
  extractDailyRecords,
  parseAcisNumber,
  type DailyClimateNormalsAndRecords,
} from "@/services/climate-context";

const ACIS_URL = "https://data.rcc-acis.org/StnData";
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

async function postAcis(params: Record<string, unknown>) {
  let res: Response;
  try {
    res = await fetch(ACIS_URL, {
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

  const parsed = acisResponseSchema.parse(await res.json());
  if (parsed.error) {
    throw new ProviderError("acis", `ACIS error: ${parsed.error}`);
  }
  return parsed;
}

/**
 * Formats the current calendar date in America/Chicago (Central Time) so
 * Minneapolis daily records match local climate day boundaries.
 */
export function getMinneapolisLocalDate(now = new Date()): {
  isoDate: string;
  monthDay: string;
  year: number;
  dateLabel: string;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === "year")?.value ?? "2026");
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";

  const dateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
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

export async function fetchMinneapolisDailyClimate(
  now = new Date()
): Promise<{
  climate: DailyClimateNormalsAndRecords;
  degradedSources: string[];
  fetchedAt: string;
}> {
  const fetchedAt = now.toISOString();
  const { isoDate, monthDay, year, dateLabel } = getMinneapolisLocalDate(now);
  const degradedSources: string[] = [];

  const [normalsRes, recordsRes] = await Promise.allSettled([
    postAcis({
      sid: MSP_THREADEX_SID,
      date: isoDate,
      elems: [
        { name: "maxt", normal: "1" },
        { name: "mint", normal: "1" },
      ],
    }),
    postAcis({
      sid: MSP_THREADEX_SID,
      sdate: `1872-${monthDay}`,
      edate: `${year - 1}-${monthDay}`,
      elems: [
        { name: "maxt", interval: [1, 0, 0], duration: 1 },
        { name: "mint", interval: [1, 0, 0], duration: 1 },
      ],
    }),
  ]);

  let normalHighF: number | null = null;
  let normalLowF: number | null = null;
  let stationName = "Minneapolis–St. Paul (ThreadEx)";

  if (normalsRes.status === "fulfilled") {
    if (normalsRes.value.meta?.name) {
      stationName = normalsRes.value.meta.name;
    }
    const row = normalsRes.value.data?.[0];
    if (row) {
      normalHighF = parseAcisNumber(row[1]);
      normalLowF = parseAcisNumber(row[2]);
    }
  } else {
    degradedSources.push(
      `ACIS Daily Normals (${normalsRes.reason instanceof Error ? normalsRes.reason.message : "unavailable"})`
    );
  }

  let recordHighF: number | null = null;
  let recordHighYear: number | null = null;
  let recordLowF: number | null = null;
  let recordLowYear: number | null = null;
  let periodStartYear: number | null = null;

  if (recordsRes.status === "fulfilled" && recordsRes.value.data) {
    const rec = extractDailyRecords(recordsRes.value.data);
    recordHighF = rec.recordHighF;
    recordHighYear = rec.recordHighYear;
    recordLowF = rec.recordLowF;
    recordLowYear = rec.recordLowYear;
    periodStartYear = rec.periodStartYear;
  } else if (recordsRes.status === "rejected") {
    degradedSources.push(
      `ACIS Daily Records (${recordsRes.reason instanceof Error ? recordsRes.reason.message : "unavailable"})`
    );
  }

  return {
    climate: {
      stationId: MSP_THREADEX_SID,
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
