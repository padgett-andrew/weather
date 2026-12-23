---
name: Agent Task
about: Well-scoped vertical slice ready for an autonomous agent or solo founder to implement
title: "[Task] "
labels: ["ready-for-agent"]
assignees: []
---

## Goal & User Outcome
<!-- 1–2 sentences: what concrete meteorological, UI, or engineering outcome is true when this slice lands? -->

## Behavioral Acceptance Criteria / Evals
<!-- Define concrete, executable checks (offline Vitest unit/contract test, AI eval case in `tests/ai-interpreter.test.ts`, or browser check) -->
- [ ] 
- [ ] 
- [ ] 

## Scope & File Boundaries
<!-- List shared config/lock files (`wrangler.jsonc`, `Dockerfile`, `package.json`, `.github/workflows/**`) and sibling slice paths under Out of scope; parsed by `agent-prompt-builder.mjs` as a hard forbidden-path guard. -->

**In scope:**
- `src/...`
- `tests/...`

**Out of scope (do not modify):**
- `wrangler.jsonc`
- `Dockerfile`
- `package.json`
- `.github/workflows/**`

## Verification
- [ ] New or updated offline behavioral tests / AI evals pass (`npm run eval:ai` if touching AI interpreter or snapshot context)
- [ ] Canonical repo verification passes (`npm run verify`)
- [ ] Strict DAG boundaries (`src/services/domain/` pure, Worker vs. Node separation) and `@apadgett/design` (`cerulean`) + `copy-restraint` invariants preserved
- [ ] UI verified on desktop + mobile (`390x844`) in Light & Dark themes (if applicable)

## Automerge Eligibility
<!-- Low-risk slices only (`chore`, `drift`, `docs`, or explicit `agent-automerge` opt-in). Changes touching wrangler, Dockerfile, `.github/` workflows, auth, or secrets are ALWAYS ineligible for automerge. -->
- [ ] **Ineligible — human review required** (default; mandatory if touching wrangler, Dockerfile, workflows, provider security, or secrets)
- [ ] **Eligible for automerge** (low-risk `chore` / `drift` / `docs` / `agent-automerge` slice with zero sensitive paths)
