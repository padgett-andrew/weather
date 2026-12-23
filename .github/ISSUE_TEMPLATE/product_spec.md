---
name: Product Spec
about: Concise 1-page PM decision brief before slicing into agent-ready vertical tasks
title: "[Spec] "
labels: ["spec"]
assignees: []
---

## Problem & User Outcome
<!-- What user pain or meteorological decision need is solved, and what observable behavior improves on weather.apadgett.com? -->

## Non-Goals
<!-- Explicitly list what we are NOT building in this iteration to prevent scope creep. -->
- 

## Domain & Design Constraints
<!-- Reference applicable guardrails: `AGENTS.md` (strict DAG, pure `src/services/domain/`, Zod + `AbortSignal.timeout` providers, never coerce missing values to `0`), `DESIGN.md` (`cerulean` accent, max 1 tonal containment level, open-canvas SVG charts), and `copy-restraint` End-User Value Test. -->
- 

## AI Restraint Check
<!-- Zero-AI-by-default: explain why deterministic meteorological computation/UI is sufficient, OR justify why an LLM is strictly necessary and what offline/live-canary evals (`npm run eval:ai`) guard it. -->
- **Requires AI / LLM?** No / Yes (justification):
- **Deterministic alternative considered:**

## Executable Evals / Acceptance Criteria
<!-- Concrete failing tests, Zod/provider contracts, AI eval cases (`tests/ai-interpreter.test.ts`), or browser checks that define "done". -->
- [ ] 
- [ ] 

## Vertical Slice Plan
<!-- 2–5 conflict-free slices with disjoint file ownership (zero parallel edits to `wrangler.jsonc`, `Dockerfile`, `package.json`, `src/lib/types/weather.ts`). -->
1. **Slice 1 (Foundation / Contract):** <!-- issue link once created -->
2. **Slice 2:** <!-- issue link once created -->
3. **Optional 2-Variant UX Spike:** Needed / Not needed
