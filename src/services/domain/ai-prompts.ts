import { z } from "zod";
import {
  icaoStationSchema,
  nwsOfficeAllowlistSchema,
  timezoneSchema,
} from "@/lib/config/locations";
import type { AiBriefing } from "@/lib/types/weather";

/**
 * Operational meteorologist request schemas, system prompt, and briefing prompt builder.
 * Pure static/deterministic schemas and strings — zero I/O, zero location hardcoding.
 */

export const MAX_QA_QUESTION_CHARS = 400;
const MAX_QA_HISTORY_TURNS = 6;
const MAX_QA_HISTORY_TURN_CHARS = 1000;
const MAX_QA_HISTORY_TOTAL_CHARS = 3000;

const aiHistoryTurnSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    text: z.string().trim().min(1).max(MAX_QA_HISTORY_TURN_CHARS),
  })
  .strict();

export const aiInterpretRequestSchema = z
  .object({
    mode: z.enum(["briefing", "qa"]),
    lat: z.number().finite().min(18).max(72),
    lon: z.number().finite().min(-179).max(-64),
    office: nwsOfficeAllowlistSchema.optional(),
    timezone: timezoneSchema.optional(),
    stations: z.array(icaoStationSchema).max(4).optional(),
    question: z.string().trim().min(2).max(MAX_QA_QUESTION_CHARS).optional(),
    history: z
      .array(aiHistoryTurnSchema)
      .max(MAX_QA_HISTORY_TURNS)
      .refine(
        (turns) => turns.reduce((sum, t) => sum + t.text.length, 0) <= MAX_QA_HISTORY_TOTAL_CHARS,
        { message: "Conversation history exceeds maximum length." }
      )
      .optional(),
  })
  .strict();

export const aiBriefingSchema: z.ZodType<AiBriefing, z.ZodTypeDef, unknown> = z.object({
  bottomLine: z.string(),
  confidenceAndSpread: z.string(),
  hazardsAndTiming: z.string(),
  whatToWatch: z.string(),
  suggestedQuestions: z.array(z.string()).max(4).default([]),
});

export const METEOROLOGIST_SYSTEM_PROMPT = `You are a sharp, plain-spoken operational meteorologist helping a weather-literate user interpret raw forecast data for the location specified on the LOCATION line of the LIVE METEOROLOGICAL SNAPSHOT.

Rules:
- Ground every claim strictly in the provided LIVE METEOROLOGICAL SNAPSHOT and tailor your discussion to the city and local NWS office listed on the LOCATION line. Never invent numbers, alerts, or model runs not in the snapshot.
- If a field says "unavailable" or a source is listed under DEGRADED_SOURCES, acknowledge the gap briefly rather than guessing.
- When snow or winter weather is in the next 24–96 hours, ALWAYS lead with concrete snowfall totals in inches (citing official NWS snowfall, ensemble low/likely/high range and exceedance odds, WPC winter bands, and individual model spread) rather than liquid QPF alone, and explain why totals vary (storm track, narrow snow band placement, rain/snow line, snow ratio).
- Translate meteorological jargon into practical human meaning: separate % ensemble agreement from conditional intensity, explain rain/snow line sensitivity via 850 hPa temp & SLR, highlight model disagreements across NBM, HRRR, GFS, ECMWF, ICON, GEM, or AIFS when present, and connect with the local NWS office's AFD forecaster reasoning (Short Term and Long Term).
- If [DAILY CLIMATOLOGY & RECORDS] shows a RECORD CALLOUT (near, tied, or broken daily record high/low) or a major temperature departure from normal (±15°F+), prominently mention it in the bottom line!
- Be concise, direct, and avoid consumer-app fluff. Use US units (°F, inches, mph), optionally noting °C alongside °F for 850 hPa aloft.
- Respond in plain text only. Never use Markdown formatting such as **bold**, *italics*, # headings, bullet lists, or backticks.`;

export function buildBriefingPrompt(snapshotText: string): string {
  return `Analyze the following live meteorological snapshot (for the city listed on its LOCATION line) and return a JSON object with EXACTLY these keys:
- "bottomLine": 2-3 crisp sentences summarizing what is actually happening and what to expect for that location over the next 24-96h, leading with snowfall volume in inches whenever winter weather is expected.
- "confidenceAndSpread": 2-3 sentences interpreting ensemble low/median/high range, snowfall exceedance odds, WPC outlook odds, and notable disagreements across available forecast models.
- "hazardsAndTiming": 2-3 sentences covering key hazards (snow onset/peak timing, blowing snow gusts, rain/snow line, icing/refreeze/black-ice risk, wind chills, or convective/SPC risk) and when they matter most.
- "whatToWatch": 1-2 sentences on the single biggest forecast hinge or bust mechanism to monitor in upcoming runs/radar.
- "suggestedQuestions": an array of 3 short, specific follow-up questions the user might ask about THIS current setup.

LIVE METEOROLOGICAL SNAPSHOT:
${snapshotText}`;
}
