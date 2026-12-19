interface SnapshotIntegrityReport {
  readonly ok: boolean;
  readonly issues: readonly string[];
}

const INVALID_VALUE_TOKENS_RE = /\b(?:NaN|undefined|Infinity)\b|:\s*null\b/;
const INVALID_NUMERIC_ONLY_RE = /\b(?:NaN|Infinity)\b|:\s*null\b/;

/**
 * Deterministic numeric and null-safety guardrail for server-assembled
 * meteorological snapshots prior to LLM invocation.
 * Free-form external NWS prose (AFD body, alert headlines, LSR text) is excluded
 * from English-word `"undefined"` false positives (e.g. "undefined frontal boundary").
 */
export function auditSnapshotIntegrity(snapshotText: string): SnapshotIntegrityReport {
  const issues: string[] = [];
  if (!snapshotText.startsWith("LOCATION: ")) {
    issues.push("Snapshot missing canonical LOCATION header");
  }
  if (!snapshotText.includes("SNAPSHOT_GENERATED_UTC: ")) {
    issues.push("Snapshot missing SNAPSHOT_GENERATED_UTC timestamp");
  }
  if (snapshotText.length > 11500) {
    issues.push("Snapshot exceeds 11500 character budget");
  }

  let inFreeFormAfd = false;
  let leakedToken = false;
  for (const line of snapshotText.split("\n")) {
    if (line.startsWith("[")) {
      inFreeFormAfd = /^\[NWS [A-Z0-9]+ AFD\]/.test(line);
      if (INVALID_VALUE_TOKENS_RE.test(line)) {
        leakedToken = true;
        break;
      }
      continue;
    }
    if (inFreeFormAfd) continue;
    const isExternalProseLine =
      line.startsWith("[ACTIVE NWS ALERTS]:") || line.startsWith("- LSR:");
    const pattern = isExternalProseLine ? INVALID_NUMERIC_ONLY_RE : INVALID_VALUE_TOKENS_RE;
    if (pattern.test(line)) {
      leakedToken = true;
      break;
    }
  }
  if (leakedToken) {
    issues.push("Snapshot leaked raw null, NaN, Infinity, or undefined value");
  }
  return { ok: issues.length === 0, issues };
}
