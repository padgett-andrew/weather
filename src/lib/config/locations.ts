import { z } from "zod";

export interface MetroStation {
  readonly id: string;
  readonly name: string;
  readonly role: "primary" | "reliever";
  readonly lat: number;
  readonly lon: number;
}

export interface LocationConfig {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
  readonly nwsOffice: string;
  readonly nwsGridX: number;
  readonly nwsGridY: number;
  readonly nexradSite: string;
  readonly stations: readonly MetroStation[];
  readonly isUs?: boolean;
}

export const MINNEAPOLIS_LOCATION: LocationConfig = {
  id: "minneapolis-mn",
  name: "Minneapolis",
  state: "MN",
  lat: 44.9778,
  lon: -93.265,
  timezone: "America/Chicago",
  nwsOffice: "MPX",
  nwsGridX: 107,
  nwsGridY: 71,
  nexradSite: "KMPX",
  isUs: true,
  stations: [
    {
      id: "KMSP",
      name: "Minneapolis–St. Paul Intl",
      role: "primary",
      lat: 44.8831,
      lon: -93.2289,
    },
    {
      id: "KMIC",
      name: "Crystal Airport",
      role: "reliever",
      lat: 45.0619,
      lon: -93.3539,
    },
    {
      id: "KSTP",
      name: "St. Paul Downtown",
      role: "reliever",
      lat: 44.9345,
      lon: -93.06,
    },
    {
      id: "KFCM",
      name: "Flying Cloud (Eden Prairie)",
      role: "reliever",
      lat: 44.8272,
      lon: -93.4571,
    },
  ],
};

const MINNEAPOLIS_PROXIMITY_DEG = 0.05;

export function isNearMinneapolis(lat: number, lon: number): boolean {
  return (
    Math.abs(lat - MINNEAPOLIS_LOCATION.lat) < MINNEAPOLIS_PROXIMITY_DEG &&
    Math.abs(lon - MINNEAPOLIS_LOCATION.lon) < MINNEAPOLIS_PROXIMITY_DEG
  );
}

/** Checks whether coordinates fall within NWS coverage (CONUS, AK, HI, PR/VI, Guam/CNMI, American Samoa). */
export function isUsNwsBounds(lat: number, lon: number): boolean {
  const conusAkHiPr = lat >= 17.5 && lat <= 72 && lon >= -179.9 && lon <= -64;
  const guamCnmi = lat >= 12.5 && lat <= 21.5 && lon >= 144 && lon <= 146.5;
  const americanSamoa = lat >= -15 && lat <= -11 && lon >= -172 && lon <= -168;
  return conusAkHiPr || guamCnmi || americanSamoa;
}

export function isUsLocation(loc: Pick<LocationConfig, "isUs" | "nwsOffice">): boolean {
  return loc.isUs !== false && loc.nwsOffice.length > 0;
}

export const coordinatesSchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lon: z.coerce.number().finite().min(-180).max(180),
});

/** Strict 4-character ICAO/NWS station ID (e.g., KMSP, KORD, PANC). */
export const icaoStationSchema = z.string().regex(/^[A-Z0-9]{4}$/);

/** Strict 3-letter NWS WFO / CWA office code format (e.g., MPX, LOT, BOU). */
const nwsOfficeSchema = z.string().regex(/^[A-Z]{3}$/);

/** Official NWS Weather Forecast Office (WFO) identifiers across US & territories. */
const ALLOWED_NWS_OFFICES = new Set<string>([
  "ABQ",
  "ABR",
  "AFC",
  "AFG",
  "AJK",
  "AKQ",
  "ALY",
  "AMA",
  "APX",
  "ARX",
  "BGM",
  "BIS",
  "BMX",
  "BOI",
  "BOU",
  "BOX",
  "BRO",
  "BTV",
  "BUF",
  "BYZ",
  "CAE",
  "CAR",
  "CHS",
  "CLE",
  "CRP",
  "CTP",
  "CYS",
  "DDC",
  "DLH",
  "DMX",
  "DTX",
  "DVN",
  "EAX",
  "EKA",
  "EPZ",
  "EWX",
  "FFC",
  "FGF",
  "FGZ",
  "FSD",
  "FWD",
  "GGW",
  "GID",
  "GJT",
  "GLD",
  "GRB",
  "GRR",
  "GSP",
  "GUM",
  "GYX",
  "HFO",
  "HGX",
  "HNX",
  "HUN",
  "ICT",
  "ILM",
  "ILN",
  "ILX",
  "IND",
  "IWX",
  "JAN",
  "JAX",
  "JKL",
  "KEY",
  "LBF",
  "LCH",
  "LIX",
  "LKN",
  "LMK",
  "LOT",
  "LOX",
  "LSX",
  "LUB",
  "LWX",
  "LZK",
  "MAF",
  "MEG",
  "MFL",
  "MFR",
  "MHX",
  "MKX",
  "MLB",
  "MOB",
  "MPX",
  "MQT",
  "MRX",
  "MSO",
  "MTR",
  "OAX",
  "OHX",
  "OKX",
  "OTX",
  "OUN",
  "PAH",
  "PBZ",
  "PDT",
  "PHI",
  "PIH",
  "PPG",
  "PQR",
  "PSR",
  "PUB",
  "RAH",
  "REV",
  "RIW",
  "RLX",
  "RNK",
  "SEW",
  "SGF",
  "SGX",
  "SHV",
  "SJT",
  "SJU",
  "SLC",
  "STO",
  "TAE",
  "TBW",
  "TFX",
  "TOP",
  "TSA",
  "TWC",
  "UNR",
  "VEF",
]);

export const nwsOfficeAllowlistSchema = nwsOfficeSchema.refine(
  (code) => ALLOWED_NWS_OFFICES.has(code),
  { message: "Unknown NWS office identifier." }
);

function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Safe, verified IANA timezone identifier (e.g., America/Chicago, Pacific/Honolulu). */
export const timezoneSchema = z
  .string()
  .regex(/^[A-Za-z_]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?$/)
  .refine(isValidIanaTimezone, { message: "Invalid timezone identifier." });

const metroStationSchema: z.ZodType<MetroStation> = z.object({
  id: icaoStationSchema,
  name: z.string().min(1).max(120),
  role: z.enum(["primary", "reliever"]),
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

export const locationConfigSchema: z.ZodType<LocationConfig> = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  state: z.string().min(1).max(60),
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
  timezone: timezoneSchema,
  nwsOffice: z.union([nwsOfficeAllowlistSchema, z.literal("")]),
  nwsGridX: z.number().int().min(0),
  nwsGridY: z.number().int().min(0),
  nexradSite: z.string().max(8),
  stations: z.array(metroStationSchema).max(4),
  isUs: z.boolean().optional(),
});
