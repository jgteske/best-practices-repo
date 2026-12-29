# Writing New Docs

## Adding a page to an existing section

1. Create a new `.md` file under the relevant folder in `docs/` (e.g.
   `docs/typescript/my-new-topic.md`).
2. Add it to the sidebar in `docs/.vitepress/config.ts`, under the matching
   entry in `themeConfig.sidebar`. JavaScript, TypeScript and React pages
   all go in the shared `jsTsSidebar`, under the topic group they belong
   to (classes, errors, async, ...), not under their language.
3. Run `npm run docs:dev` and check it renders as expected.

## Adding a whole new top-level section

This repository is meant to grow beyond TypeScript. To start a new
best-practices guide for another topic:

1. Create a new folder under `docs/`, e.g. `docs/python/`, with its own
   `index.md` overview page.
2. Add a top-level `nav` entry and a `sidebar` entry (keyed by the folder's
   path, e.g. `"/python/"`) in `docs/.vitepress/config.ts`.
3. If the new section has runnable code examples, add a matching folder
   under `examples/` (e.g. `examples/python/`) and wire up whatever
   type-checker/linter/test runner is appropriate for that language as an
   npm script, the same way `npm run typecheck` covers `examples/typescript`.

## Keeping code samples honest

Don't paste code directly into a fenced code block if it's meant to be a
working example - paste it into a real file under `examples/` and import it
into the Markdown instead, using VitePress's snippet-import syntax:

```md
<!-- pulls in the whole file -->
<<< ../../examples/typescript/event-listeners/typed-event-emitter.ts

<!-- syntax highlighting can be forced independently of the file extension -->
<<< ../../examples/typescript/event-listeners/typed-event-emitter.ts{ts}

<!-- pulls in only the marked region (see below) -->
<<< ../../examples/javascript/packages/semver.mjs#bounds{js}

<!-- the whole file, with lines 10-20 highlighted -->
<<< ../../examples/typescript/event-listeners/typed-event-emitter.ts{10-20}
```

::: warning `{10-20}` highlights, it does not select
A line range after a snippet import still embeds the **entire** file and merely
highlights those lines. To quote part of a file, mark a region in the source and
import that instead:

```js
// #region bounds
function caretUpperBound(part) { /* … */ }
// #endregion bounds
```

The markers are stripped from the rendered snippet and the result is dedented,
so a region taken from inside a function body reads as top-level code.
:::

The path is relative to the Markdown file doing the importing (VitePress
also supports an `@` alias, but it resolves to `srcDir` - the `docs/`
folder itself - not the repository root, so a relative path is the more
predictable choice here since `examples/` lives outside `docs/`).
Because the source lives in a real `.ts` file included by `tsconfig.json`,
`npm run typecheck` fails the build the moment an example stops compiling -
docs and code cannot silently drift apart the way they can when a snippet is
only ever pasted as inert text inside a fenced code block.

## One checker per language

Each `examples/` subtree gets a verification step suited to its language, wired
up as an npm script and included in `npm run check`:

| Examples | Checked by | Script |
| --- | --- | --- |
| `examples/typescript`, `examples/react` | `tsc --noEmit` against `tsconfig.json` | `npm run typecheck` |
| `examples/react/**/*.test.tsx` | **runs** the tests with Vitest + Testing Library in jsdom (`vitest.config.ts`) | `npm run check:react` |
| `examples/bash` | `bash -n` on every `.sh`, plus `shellcheck` when it is installed; then **executes** the scripts marked `# check-bash: run` | `npm run check:bash` |
| `examples/javascript`, `examples/web` | `node --check` on every `.mjs`/`.cjs`, then **executes** each runnable file, then `node --test` | `npm run check:js` |
| `examples/python` | compiles and **executes** every standalone `.py`; when installed: `mypy --strict` (plus every quoted `<- mypy:` error), ruff, pytest, notebook execution, and building/installing the Poetry projects | `npm run check:python` |
| `examples/github-actions` | `actionlint` (with shellcheck on `run:` steps) over the example workflows and `.github/workflows`; every `must-fail/` fixture must be **rejected** with the errors its `# expect-error:` lines name | `npm run check:actions` |
| `examples/sql` | **runs** every `.sql` file in a fresh PostgreSQL database with `psql -v ON_ERROR_STOP=1`. Claims are `check_that()` / `check_fails()` / `plan_uses()` calls from `_checks.sql`. Skipped without a server, except in CI | `npm run check:sql` |
| `examples/servers` | when installed: `tofu` or `terraform` (`fmt`, `validate`), `ansible-playbook --syntax-check`, `ansible-lint`, `docker compose config` (including the Paperclip stack used by the AI guide), `docker build`, `caddy validate`. CI sets `REQUIRE_ALL_TOOLS=1`, so a missing tool fails there. Nothing is applied to a real server | `npm run check:servers` |

`scripts/check-bash.sh` is the pattern to copy for a new language: find the
example files, run the strictest checker that is guaranteed to be available,
and optionally run a better one if the machine has it. Keep the mandatory check
dependency-free so a fresh `npm install` is enough to run `npm run check`.

`scripts/check-js.sh` goes one step further and runs the examples, which is what
lets the JavaScript pages quote real program output. Every example is written to
terminate on its own; one that legitimately cannot be run unattended opts out
with a `// check-js: no-run` marker comment, which is visible in the rendered
snippet so the exemption documents itself.

`scripts/check-bash.sh` runs scripts the other way round: most shell examples
back up, delete or need root, so **running is opt-in**. A script that only works
inside its own `mktemp -d` sandbox, like every example under `examples/bash/git`,
carries a `# check-bash: run` line near the top, and the check executes it and
requires exit code 0.

Fenced code blocks are still the right choice for two things: an
**anti-pattern** (deliberately broken code that must not be checked), and
**illustrative one-liners** that are not a complete, runnable file - the
command tables throughout the Linux guide, for example.

`npm run check:snippets` (`scripts/check-snippets.mjs`) enforces this: a fenced
`ts`/`tsx`/`js`/`python`/`sql` block longer than three lines fails the build. A block
that is inline on purpose says why, on the line before it, and a page made of
one-liners (the cheat sheets) opts out once:

```md
<!-- inline-snippet: anti-pattern, must not compile -->

<!-- check-snippets: off - one-line reminders on purpose -->
```

To discuss a few lines of an example that the page already shows in full, quote
them as an **excerpt**. The marker names the source file, and the check then
requires every code line in the block to still be in that file. Indentation and
trailing comments don't count, so you can annotate the excerpt. A notebook
(`.ipynb`) works too: its cells are the source.

```md
<!-- inline-snippet: excerpt of examples/javascript/node/http-server.mjs -->
```

An excerpt can't drift from the code it quotes. If someone edits the example,
the check names the lines in the excerpt that no longer match.

## Linting the prose

`npm run check:md` runs [markdownlint](https://github.com/DavidAnson/markdownlint)
over every page. `.markdownlint-cli2.jsonc` lists the rules that are turned off
because they conflict with VitePress or this repo's style, each with the reason.
Everything else uses the defaults, and that catches real rendering bugs. A
common one is a wrapped line that starts with `- `, which turns the rest of the
sentence into a bullet.

External links are checked weekly by `.github/workflows/links.yml`
([lychee](https://github.com/lycheeverse/lychee)), not on every pull request,
so a site that is briefly down cannot block a merge. Run it by hand from the
Actions tab, or locally with `lychee 'docs/**/*.md'` if it is installed.
Internal links need no extra tool, because `vitepress build` already fails on a
dead one.
