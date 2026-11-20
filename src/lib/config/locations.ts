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

export const ALLOWED_STATION_IDS = MINNEAPOLIS_LOCATION.stations.map(
  (s) => s.id
) as [string, ...string[]];

export const coordinatesSchema = z.object({
  lat: z.coerce.number().min(18).max(72),
  lon: z.coerce.number().min(-179).max(-64),
});

export const stationIdSchema = z.enum(ALLOWED_STATION_IDS);

/** Strict 4-character ICAO/NWS station ID (e.g., KMSP, KORD, PANC). */
export const icaoStationSchema = z.string().regex(/^[A-Z0-9]{4}$/);

/** Strict 3-letter NWS WFO / CWA office code (e.g., MPX, LOT, BOU). */
export const nwsOfficeSchema = z.string().regex(/^[A-Z]{3}$/);

/** Safe IANA timezone identifier (e.g., America/Chicago, Pacific/Honolulu). */
export const timezoneSchema = z
  .string()
  .regex(/^[A-Za-z_]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?$/);

export const ALLOWED_NWP_MODELS = [
  "ncep_nbm_conus",
  "ncep_hrrr_conus",
  "gfs_seamless",
  "ecmwf_ifs025",
  "icon_seamless",
] as const;

export type NwpModelId = (typeof ALLOWED_NWP_MODELS)[number];
