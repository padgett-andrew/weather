import { NextResponse } from "next/server";
import {
  answerForecastQuestion,
  generateForecastBriefing,
} from "@/providers/gemini/client";
import { ProviderError } from "@/providers/http";
import { aiInterpretRequestSchema } from "@/services/ai-context";

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = aiInterpretRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid interpret request payload" },
      { status: 400 }
    );
  }

  const { mode, snapshotText, question, history } = parsed.data;
  if (mode === "qa" && !question) {
    return NextResponse.json(
      { error: "A question is required for qa mode" },
      { status: 400 }
    );
  }

  const fetchedAt = new Date().toISOString();

  try {
    if (mode === "briefing") {
      const { briefing, model } = await generateForecastBriefing(snapshotText);
      return NextResponse.json(
        { mode: "briefing", briefing, model, fetchedAt },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const { answer, model } = await answerForecastQuestion(
      snapshotText,
      question!,
      history
    );
    return NextResponse.json(
      { mode: "qa", answer, model, fetchedAt },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof ProviderError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status ?? 502, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { error: "Failed to generate AI interpretation" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
