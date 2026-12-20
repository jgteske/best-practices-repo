# Claude Code in a Repository

A coding agent with no project setup starts every session from scratch. It
doesn't know how to run your tests, asks before every command, and can read
your `.env`. A few committed files fix that: instructions it reads at the
start of every session, permission rules, and hooks that enforce what rules
can't express. Commit them like any other code, so everyone on the project,
and CI, works with the same agent.

This page covers Claude Code. Most agents have equivalents: Codex and others
read an `AGENTS.md`, and Claude Code reads `AGENTS.md` too.

Example: a complete setup under
[`examples/ai/claude-code`](https://github.com/jgteske/best-practices-repo/tree/main/examples/ai/claude-code).
`npm run check:js` validates it with `check.mjs`. In a real repository the
files are named `CLAUDE.md`, `.claude/` and `.mcp.json`. The example uses
`CLAUDE.example.md`, `claude/` and `mcp.json` because Claude Code loads
`CLAUDE.md` files and skills from subfolders on demand, so the real names
would turn the example into live instructions for anyone working on this
repository.

## CLAUDE.md: what every session should know

<<< ../../examples/ai/claude-code/CLAUDE.example.md{md}

`CLAUDE.md` is added to the context at the start of every session. Write
down what Claude can't easily work out from the code, and would otherwise get
wrong:

- **Commands**: how to test, lint, build and run, exactly as you'd type them.
- **Conventions** that a linter doesn't enforce.
- **Don'ts**: generated files, things that need a human, actions to avoid.

Keep it short and specific. Every line costs context in every session, and a
long list of vague rules ("write clean code") gets less attention than five
concrete ones. When Claude makes the same mistake twice, add one line. Run
`/init` to generate a first draft from the codebase, and `/memory` to see and
edit everything that's loaded.

| File | Loaded | Commit it? |
| --- | --- | --- |
| `~/.claude/CLAUDE.md` | every session, every project: your personal preferences | no |
| `./CLAUDE.md` or `./.claude/CLAUDE.md` | every session in this project | yes |
| `./CLAUDE.local.md` | after `CLAUDE.md`: your own notes for this project | no, add it to `.gitignore` |
| `CLAUDE.md` in a parent folder | at launch, before the project's own | (a monorepo root) |
| `CLAUDE.md` in a subfolder | when Claude reads or edits files in that folder | yes |

`@path/to/file` on its own line **imports** another file, such as
`@docs/architecture.md`. Imports can nest up to four levels deep, and paths are
relative to the importing file. Imports are a good way to reuse docs you
already maintain instead of copying them, but imported text costs context in
every session just like the rest.

## settings.json: permissions

<<< ../../examples/ai/claude-code/claude/settings.json{json}

| File | Scope |
| --- | --- |
| `~/.claude/settings.json` | you, in every project |
| `.claude/settings.json` | everyone on this project: commit it |
| `.claude/settings.local.json` | you, in this project: keep it out of git |

When the same key is set in several files, the more specific one wins:
managed (organisation) settings, then command-line flags, then local, then
project, then user. Permission lists are **merged** across all of them, not
replaced. The `$schema` line gives you autocompletion and validation in your
editor.

**Rules** are `Tool` or `Tool(specifier)`:

| Rule | Matches |
| --- | --- |
| `Bash(npm test)` | exactly that command |
| `Bash(npm run lint *)` | `npm run lint` followed by anything |
| `Read(./.env)`, `Read(./secrets/**)` | those files. `Read` rules also cover Grep and Glob |
| `Edit(src/**)` | edits by any of the file-editing tools |
| `WebFetch(domain:example.com)` | fetches from that domain |
| `WebFetch` | the whole tool. In `deny`, Claude doesn't even see the tool |

Rules are checked **deny first, then ask, then allow**, and the first match
wins. A deny can't be overridden by an allow anywhere else. Allow the safe,
frequent commands (tests, lint, read-only git) so you aren't asked a hundred
times a day. Put anything that leaves your machine, like `git push`, under
`ask`.

::: warning Permission rules are not a sandbox
`deny: ["Read(./.env)"]` stops the `Read` tool. It doesn't stop
`Bash(cat .env)` if Bash is allowed broadly, or a script that reads the file.
Treat rules as guard rails for an agent that's trying to help. To contain one
that might not be, run it in a container or VM with only the credentials it
needs. See [what Paperclip's permissions don't protect](./paperclip-operations#what-the-permissions-don-t-protect)
for the same point on a server.
:::

Next: [Hooks](./claude-code-hooks) enforce rules that patterns can't express,
and [Skills, Subagents & MCP](./claude-code-skills-and-mcp) extend what Claude
can do.
