import { z } from "zod";
import type { AiBriefing } from "@/lib/types/weather";
import { ProviderError } from "@/providers/http";
import {
  aiBriefingSchema,
  buildBriefingPrompt,
  METEOROLOGIST_SYSTEM_PROMPT,
} from "@/services/domain/ai-context";

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const geminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(z.object({ text: z.string().optional() })).optional(),
          })
          .optional(),
      })
    )
    .optional(),
});

const geminiErrorSchema = z.object({
  error: z
    .object({
      code: z.number().optional(),
      status: z.string().optional(),
      message: z.string().optional(),
    })
    .optional(),
});

export interface GeminiRuntimeEnv {
  readonly GEMINI_API_KEY?: string;
  readonly GEMINI_MODEL?: string;
}

function readEnvValue(
  runtimeEnv: GeminiRuntimeEnv | undefined,
  key: "GEMINI_API_KEY" | "GEMINI_MODEL"
): string | undefined {
  const fromBinding = runtimeEnv?.[key]?.trim();
  if (fromBinding) return fromBinding;
  if (typeof process === "undefined") return undefined;
  return process.env[key]?.trim() || undefined;
}

export function isGeminiConfigured(runtimeEnv?: GeminiRuntimeEnv): boolean {
  return Boolean(readEnvValue(runtimeEnv, "GEMINI_API_KEY"));
}

const BRIEFING_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    bottomLine: { type: "STRING" },
    confidenceAndSpread: { type: "STRING" },
    hazardsAndTiming: { type: "STRING" },
    whatToWatch: { type: "STRING" },
    suggestedQuestions: {
      type: "ARRAY",
      items: { type: "STRING" },
    },
  },
  required: [
    "bottomLine",
    "confidenceAndSpread",
    "hazardsAndTiming",
    "whatToWatch",
    "suggestedQuestions",
  ],
};

function getGeminiConfig(runtimeEnv?: GeminiRuntimeEnv): { apiKey: string; model: string } {
  const apiKey = readEnvValue(runtimeEnv, "GEMINI_API_KEY");
  if (!apiKey) {
    throw new ProviderError(
      "gemini",
      "GEMINI_API_KEY is not configured in the server environment.",
      503
    );
  }
  const rawModel = readEnvValue(runtimeEnv, "GEMINI_MODEL") || DEFAULT_GEMINI_MODEL;
  const model = rawModel.replace(/^models\//, "");
  return { apiKey, model };
}

async function callGemini(
  payload: Record<string, unknown>,
  runtimeEnv?: GeminiRuntimeEnv
): Promise<{ text: string; model: string }> {
  const { apiKey, model } = getGeminiConfig(runtimeEnv);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    throw new ProviderError("gemini", `Gemini request failed: ${msg}`, 502);
  }

  if (!res.ok) {
    let detail = "";
    try {
      const errBody = geminiErrorSchema.safeParse(await res.json());
      const errStatus = errBody.success ? errBody.data.error?.status : undefined;
      const errMsg = errBody.success ? errBody.data.error?.message : undefined;
      if (errMsg) {
        const sanitized = errMsg.replaceAll(apiKey, "[REDACTED]").slice(0, 220);
        detail = errStatus ? ` (${errStatus}): ${sanitized}` : `: ${sanitized}`;
      }
    } catch {
      // Non-JSON upstream error body
    }

    throw new ProviderError(
      "gemini",
      `Gemini API returned HTTP ${res.status}${detail}`,
      res.status === 429 ? 429 : 502
    );
  }

  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    throw new ProviderError("gemini", "Gemini returned invalid JSON", 502);
  }
  const parsed = geminiResponseSchema.safeParse(raw);
  const text = parsed.success
    ? parsed.data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim()
    : "";

  if (!text) {
    throw new ProviderError("gemini", "Gemini returned an empty response", 502);
  }

  return { text, model };
}

export async function generateForecastBriefing(
  snapshotText: string,
  runtimeEnv?: GeminiRuntimeEnv
): Promise<{ briefing: AiBriefing; model: string }> {
  const { text, model } = await callGemini(
    {
      system_instruction: {
        parts: [{ text: METEOROLOGIST_SYSTEM_PROMPT }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: buildBriefingPrompt(snapshotText) }],
        },
      ],
      generationConfig: {
        maxOutputTokens: 2048,
        responseMimeType: "application/json",
        responseSchema: BRIEFING_RESPONSE_SCHEMA,
        thinkingConfig: { thinkingLevel: "low" },
      },
    },
    runtimeEnv
  );

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    throw new ProviderError("gemini", "Gemini briefing response was not valid JSON", 502);
  }

  const validated = aiBriefingSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new ProviderError("gemini", "Gemini briefing JSON did not match expected schema", 502);
  }

  return { briefing: validated.data, model };
}

export async function answerForecastQuestion(
  snapshotText: string,
  question: string,
  history: readonly { role: "user" | "assistant"; text: string }[] = [],
  runtimeEnv?: GeminiRuntimeEnv
): Promise<{ answer: string; model: string }> {
  const contents: { role: "user" | "model"; parts: { text: string }[] }[] = [];

  for (const turn of history.slice(-6)) {
    contents.push({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.text }],
    });
  }

  contents.push({
    role: "user",
    parts: [{ text: question }],
  });

  const { text, model } = await callGemini(
    {
      system_instruction: {
        parts: [
          {
            text: `${METEOROLOGIST_SYSTEM_PROMPT}\n\nLIVE METEOROLOGICAL SNAPSHOT:\n${snapshotText}`,
          },
        ],
      },
      contents,
      generationConfig: {
        maxOutputTokens: 1024,
        thinkingConfig: { thinkingLevel: "low" },
      },
    },
    runtimeEnv
  );

  return { answer: text, model };
}
