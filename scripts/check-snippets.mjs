#!/usr/bin/env node
// Fails when a docs page pastes runnable-looking code into a fenced block
// instead of importing it from examples/ with `<<<` (see docs/guide/writing-docs.md).
//
// A fenced block is flagged when its language is one we can check
// (ts/tsx/js/python/sql ...) and it is longer than MAX_INLINE_LINES lines.
// Deliberate inline code opts out, visibly, in the Markdown source:
//
//   <!-- inline-snippet: anti-pattern -->     on the line before one block
//   <!-- check-snippets: off -->              anywhere on a page (cheatsheets)
//
// Blocks that existed before this check are counted per page in
// scripts/snippets-baseline.json. A page may not exceed its count; when the
// count drops (a block was moved to examples/), the baseline must be lowered
// too, so it only ever shrinks. `--update-baseline` rewrites it.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = join(import.meta.dirname, "..");
const baselinePath = join(root, "scripts/snippets-baseline.json");
const CHECKED_LANGS = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "python", "py", "sql"]);
const MAX_INLINE_LINES = 3;

/** Blocks on a page that should have been `<<<` imports. */
function offenders(markdown) {
  const out = [];
  const rows = markdown.split("\n");
  let open = null;
  let pageOff = false;
  rows.forEach((row, i) => {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(row);
    if (open) {
      // A fence closes only with the same character, at least as long, and no info string.
      if (m && m[1][0] === open.fence[0] && m[1].length >= open.fence.length && !m[2].trim()) {
        out.push(open);
        open = null;
      } else {
        open.lines++;
      }
    } else if (m) {
      let prev = i - 1;
      while (prev >= 0 && !rows[prev].trim()) prev--;
      open = {
        fence: m[1],
        lang: (/^\s*([\w-]+)/.exec(m[2])?.[1] ?? "").toLowerCase(),
        line: i + 1,
        marked: prev >= 0 && /<!--\s*inline-snippet:\s*\S/.test(rows[prev]),
        lines: 0,
      };
    } else if (/^<!--\s*check-snippets:\s*off\b/.test(row)) {
      pageOff = true; // only outside a code block, so a documented example of the marker doesn't count
    }
  });
  if (pageOff) return [];
  return out.filter((b) => CHECKED_LANGS.has(b.lang) && b.lines > MAX_INLINE_LINES && !b.marked);
}

// Self-check of the parser, run every time (cheap, and the check is only as good as it).
const code = (lang, n) => [`\`\`\`${lang}`, ...Array(n).fill("x"), "```"].join("\n");
assert.equal(offenders(code("ts", 4)).length, 1);
assert.equal(offenders(code("ts{1,2}", 4)).length, 1, "highlight suffix is still ts");
assert.equal(offenders(code("ts", 3)).length, 0, "short blocks are fine");
assert.equal(offenders(code("bash", 9)).length, 0, "unchecked language");
assert.equal(offenders(code("", 9)).length, 0, "output block");
assert.equal(offenders(`<!-- inline-snippet: anti-pattern -->\n\n${code("js", 9)}`).length, 0);
assert.equal(offenders(`<!-- check-snippets: off -->\n${code("js", 9)}`).length, 0);
assert.equal(offenders(["````md", code("ts", 9), "````"].join("\n")).length, 0, "nested fence");
assert.equal(offenders(["```md", "<!-- check-snippets: off -->", "```", code("js", 9)].join("\n")).length, 1,
  "a marker quoted inside a code block does not switch the page off");

const docs = join(root, "docs");
const pages = readdirSync(docs, { withFileTypes: true, recursive: true })
  .filter((e) => e.isFile() && e.name.endsWith(".md"))
  .map((e) => join(e.parentPath, e.name))
  .filter((p) => !relative(docs, p).startsWith(`.vitepress${sep}`))
  .sort();

const found = {};
for (const page of pages) {
  const blocks = offenders(readFileSync(page, "utf8"));
  if (blocks.length) found[relative(root, page)] = blocks;
}
const counts = Object.fromEntries(Object.entries(found).map(([f, b]) => [f, b.length]));

if (process.argv.includes("--update-baseline")) {
  writeFileSync(baselinePath, JSON.stringify(counts, null, 2) + "\n");
  console.log(`baseline written: ${Object.keys(counts).length} pages`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
let failed = false;
for (const [file, blocks] of Object.entries(found)) {
  const allowed = baseline[file] ?? 0;
  if (blocks.length > allowed) {
    failed = true;
    console.error(`  NEW INLINE CODE  ${file}: ${blocks.length} blocks, baseline ${allowed}`);
    for (const b of blocks) console.error(`    ${file}:${b.line}  \`\`\`${b.lang} (${b.lines} lines)`);
  }
}
for (const [file, allowed] of Object.entries(baseline)) {
  if ((counts[file] ?? 0) < allowed) {
    failed = true;
    console.error(`  BASELINE STALE  ${file}: ${counts[file] ?? 0} blocks, baseline ${allowed}`);
  }
}
if (failed) {
  console.error(
    "\nMove the code into examples/ and import it with <<<, or mark a deliberate inline\n" +
      "block with <!-- inline-snippet: <reason> --> on the line before it. After moving\n" +
      "blocks out, lower the baseline: node scripts/check-snippets.mjs --update-baseline",
  );
  process.exit(1);
}
const debt = Object.values(baseline).reduce((a, b) => a + b, 0);
console.log(`snippets ok: ${pages.length} pages, ${debt} baselined inline blocks still to move into examples/`);
