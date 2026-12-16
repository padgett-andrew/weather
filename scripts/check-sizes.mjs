#!/usr/bin/env node
/**
 * Enforces AGENTS.md Section 1 file size limits on src/**\/*.{ts,tsx,css}:
 * - Target: <= 400 lines (warns above 400)
 * - Hard ceiling: 500 lines (exits non-zero above 500)
 */
import fs from "node:fs";
import path from "node:path";

const TARGET_LIMIT = 400;
const HARD_LIMIT = 500;
const SRC_DIR = path.resolve(process.cwd(), "src");
const EXTENSIONS = new Set([".ts", ".tsx", ".css"]);

/** @param {string} dir */
function walk(dir) {
  /** @type {string[]} */
  const files = [];
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name))) {
      files.push(full);
    }
  }
  return files;
}

const files = walk(SRC_DIR).sort();
let violations = 0;
let warnings = 0;

for (const file of files) {
  const content = fs.readFileSync(file, "utf8");
  const lines =
    content.length === 0 ? 0 : content.split(/\r?\n/).length - (content.endsWith("\n") ? 1 : 0);
  const rel = path.relative(process.cwd(), file);

  if (lines > HARD_LIMIT) {
    console.error(`FAIL  ${rel}: ${lines} lines (hard limit: ${HARD_LIMIT})`);
    violations += 1;
  } else if (lines > TARGET_LIMIT) {
    console.warn(`WARN  ${rel}: ${lines} lines (target: <= ${TARGET_LIMIT})`);
    warnings += 1;
  }
}

if (violations > 0) {
  console.error(
    `\ncheck:sizes failed: ${violations} file(s) exceed the ${HARD_LIMIT}-line hard ceiling.`
  );
  process.exit(1);
}

console.log(
  `check:sizes passed: ${files.length} file(s) checked (${warnings} warning(s), 0 violations).`
);
