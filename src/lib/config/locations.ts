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

export const ALLOWED_STATION_IDS = MINNEAPOLIS_LOCATION.stations.map((s) => s.id) as [
  string,
  ...string[],
];

export const coordinatesSchema = z.object({
  lat: z.coerce.number().min(18).max(72),
  lon: z.coerce.number().min(-179).max(-64),
});

export const stationIdSchema = z.enum(ALLOWED_STATION_IDS);

/** Strict 4-character ICAO/NWS station ID (e.g., KMSP, KORD, PANC). */
export const icaoStationSchema = z.string().regex(/^[A-Z0-9]{4}$/);

/** Strict 3-letter NWS WFO / CWA office code format (e.g., MPX, LOT, BOU). */
export const nwsOfficeSchema = z.string().regex(/^[A-Z]{3}$/);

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

/** Safe IANA timezone identifier (e.g., America/Chicago, Pacific/Honolulu). */
export const timezoneSchema = z
  .string()
  .regex(/^[A-Za-z_]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?$/);
