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
// An excerpt of a checked example says where it comes from, and is then held to it:
// every code line in the block must still exist in that file (comments aside).
//
//   <!-- inline-snippet: excerpt of examples/javascript/node/http-server.mjs -->
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = join(import.meta.dirname, "..");
const CHECKED_LANGS = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "python", "py", "sql"]);
const MAX_INLINE_LINES = 3;

/** Every fenced block on a page, and whether the page opted out. */
function parse(markdown) {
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
        open.body.push(row);
      }
    } else if (m) {
      let prev = i - 1;
      while (prev >= 0 && !rows[prev].trim()) prev--;
      open = {
        fence: m[1],
        lang: (/^\s*([\w-]+)/.exec(m[2])?.[1] ?? "").toLowerCase(),
        line: i + 1,
        marked: prev >= 0 && /<!--\s*inline-snippet:\s*\S/.test(rows[prev]),
        excerptOf: prev >= 0 ? /<!--\s*inline-snippet:\s*excerpt of (\S+?)\s*-->/.exec(rows[prev])?.[1] : undefined,
        lines: 0,
        body: [],
      };
    } else if (/^<!--\s*check-snippets:\s*off\b/.test(row)) {
      pageOff = true; // only outside a code block, so a documented example of the marker doesn't count
    }
  });
  return { blocks: out, pageOff };
}

/** Blocks on a page that should have been `<<<` imports. */
function offenders(markdown) {
  const { blocks, pageOff } = parse(markdown);
  if (pageOff) return [];
  return blocks.filter((b) => CHECKED_LANGS.has(b.lang) && b.lines > MAX_INLINE_LINES && !b.marked);
}

// A line of code without indentation and without a trailing `// ...` or `# ...` comment.
const codeOf = (line) => line.replace(/\s+(\/\/|#)\s.*$/, "").trim();

/** Excerpt blocks with lines that are no longer in their source file: [{ line, source, missing }]. */
function driftedExcerpts(markdown, readSource) {
  return parse(markdown).blocks.filter((b) => b.excerptOf).flatMap((b) => {
    let source;
    try {
      source = new Set(readSource(b.excerptOf).split("\n").map(codeOf));
    } catch {
      return [{ line: b.line, source: b.excerptOf, missing: ["(source file not found)"] }];
    }
    const missing = b.body.map(codeOf).filter((code) => code && !code.startsWith("//") && !code.startsWith("#") && !source.has(code));
    return missing.length ? [{ line: b.line, source: b.excerptOf, missing }] : [];
  });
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
const excerpt = (...lines) => ["<!-- inline-snippet: excerpt of a.js -->", "```js", ...lines, "```"].join("\n");
const source = () => "function f() {\n  return 1; // one\n}\n";
assert.equal(offenders(excerpt("a", "b", "c", "d")).length, 0, "an excerpt counts as marked");
assert.deepEqual(driftedExcerpts(excerpt("  return 1;", "// added note", "}"), source), [], "same code, other indent and comments");
assert.deepEqual(driftedExcerpts(excerpt("return 2;"), source)[0].missing, ["return 2;"], "changed code is caught");

const docs = join(root, "docs");
const pages = readdirSync(docs, { withFileTypes: true, recursive: true })
  .filter((e) => e.isFile() && e.name.endsWith(".md"))
  .map((e) => join(e.parentPath, e.name))
  .filter((p) => !relative(docs, p).startsWith(`.vitepress${sep}`))
  .sort();

// A notebook's code is the source of its cells, not the JSON around it.
function readSource(path) {
  const text = readFileSync(join(root, path), "utf8");
  if (!path.endsWith(".ipynb")) return text;
  return JSON.parse(text).cells.map((cell) => [cell.source].flat().join("")).join("\n");
}

const found = {};
const drifted = [];
for (const page of pages) {
  const markdown = readFileSync(page, "utf8");
  const blocks = offenders(markdown);
  if (blocks.length) found[relative(root, page)] = blocks;
  for (const d of driftedExcerpts(markdown, readSource)) {
    drifted.push({ page: relative(root, page), ...d });
  }
}
let failed = false;
for (const d of drifted) {
  failed = true;
  console.error(`  EXCERPT DRIFT  ${d.page}:${d.line} no longer matches ${d.source}:`);
  for (const line of d.missing) console.error(`    ${line}`);
}
for (const [file, blocks] of Object.entries(found)) {
  failed = true;
  for (const b of blocks) console.error(`  INLINE CODE  ${file}:${b.line}  \`\`\`${b.lang} (${b.lines} lines)`);
}
if (failed) {
  console.error(
    "\nMove the code into examples/ and import it with <<<, mark an excerpt with\n" +
      "<!-- inline-snippet: excerpt of examples/... --> (it must then match that file),\n" +
      "or mark a deliberate inline block with <!-- inline-snippet: <reason> -->.",
  );
  process.exit(1);
}
console.log(`snippets ok: ${pages.length} pages, no unchecked inline code`);
