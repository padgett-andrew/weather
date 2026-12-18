import type { AfdSection, ParsedAfd } from "@/lib/types/weather";

const SECTION_HEADER_REGEX = /^\.([A-Z][A-Z0-9 /&-]{1,40})\.\.\./gm;

/**
 * Unwraps hard 68-column NWS line breaks into flowing paragraphs while
 * preserving intentional bullet points and blank-line paragraph breaks.
 */
function cleanNwsParagraphs(text: string): string {
  const cleaned = text
    .replace(/\r\n/g, "\n")
    .replace(/\n&&\s*$/g, "")
    .trim();

  if (!cleaned) return "";

  const blocks = cleaned.split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split("\n").map((l) => l.trimEnd());
      const out: string[] = [];
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const prev = out[out.length - 1];
        if (/^[-*•]\s/.test(trimmed) || prev === undefined || /^[-*•]\s/.test(prev)) {
          out.push(trimmed);
        } else {
          out[out.length - 1] = `${prev} ${trimmed}`;
        }
      }
      return out.join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}

function normalizeKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/**
 * Parses a raw NWS Area Forecast Discussion (e.g., MPX Twin Cities AFD)
 * into structured sections without losing the full raw text.
 */
export function parseAfd(
  rawText: string,
  meta: { productId: string; issuingOffice: string; issuedAt: string | null }
): ParsedAfd {
  const normalized = rawText.replace(/\r\n/g, "\n");
  const matches = [...normalized.matchAll(SECTION_HEADER_REGEX)];

  const sections: AfdSection[] = [];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const headerGroup = match?.[1];
    if (!match || !headerGroup) continue;
    const title = headerGroup.trim();
    const startIdx = (match.index ?? 0) + match[0].length;
    const nextMatch = matches[i + 1];
    const endIdx = nextMatch ? (nextMatch.index ?? normalized.length) : normalized.length;

    const rawBody = normalized.slice(startIdx, endIdx).split(/\n\$\$/)[0] ?? "";
    const body = cleanNwsParagraphs(rawBody);
    if (!body) continue;

    sections.push({
      key: normalizeKey(title),
      title,
      body,
    });
  }

  const findSection = (predicates: readonly string[]): string | null => {
    const found = sections.find((s) => predicates.some((p) => s.key.includes(p)));
    return found ? found.body : null;
  };

  // Forecaster signature typically appears near the end after $$ (e.g., "DISCUSSION...BPH")
  const sigMatch = normalized.match(/(?:DISCUSSION|SHORT TERM|LONG TERM)\.\.\.([A-Z0-9/]{2,12})/i);

  return {
    productId: meta.productId,
    issuingOffice: meta.issuingOffice,
    issuedAt: meta.issuedAt,
    keyMessages: findSection(["key_messages", "key_message"]),
    shortTerm: findSection(["short_term", "near_term", "today", "tonight"]),
    longTerm: findSection(["long_term", "extended"]),
    discussion: findSection(["discussion", "synopsis"]),
    aviation: findSection(["aviation"]),
    forecaster: sigMatch?.[1] ? sigMatch[1].toUpperCase() : null,
    sections,
    rawText: normalized,
  };
}
