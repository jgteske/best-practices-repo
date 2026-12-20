# Skills, Subagents & MCP

`CLAUDE.md` is loaded into every session, so it has to stay short. The
extension points on this page are loaded only when needed:

- **Skills**: instructions for one kind of task.
- **Subagents**: a separate context with its own instructions and tools.
- **MCP servers**: new tools, like a database or an issue tracker.

Examples: under [`examples/ai/claude-code/claude`](https://github.com/jgteske/best-practices-repo/tree/main/examples/ai/claude-code/claude),
validated by `check.mjs`. The same check also validates this repository's own
skill, [`.claude/skills/drawio`](https://github.com/jgteske/best-practices-repo/tree/main/.claude/skills/drawio).

## Skills

<<< ../../examples/ai/claude-code/claude/skills/release-notes/SKILL.md{md}

A skill is a folder with a `SKILL.md`: in `.claude/skills/<name>/` for the
project (commit it) or `~/.claude/skills/<name>/` for yourself. Claude always
sees each skill's `name` and `description`. It reads the full `SKILL.md` only
when it decides the skill fits the task, or when you type `/release-notes`.
Supporting files, such as `references/categories.md` here, are read only when
`SKILL.md` points to them. That's why a project can have dozens of skills
without filling the context.

- **The description decides when the skill is used.** Say what it does *and*
  when to use it, in the words a user would type. A vague description means
  the skill never gets picked.
- **Write steps, not essays.** A skill is a checklist for a task Claude would
  otherwise do slightly differently each time. Keep `SKILL.md` under 500 lines
  and move details into supporting files.
- `allowed-tools` (space-separated) pre-approves the commands the skill needs
  while it runs. `disable-model-invocation: true` makes a skill run only when
  you type its `/name`. Use that for anything with side effects, such as a
  deploy.

Files in `.claude/commands/*.md` still work as `/name` commands. Skills replace
them: same frontmatter, plus supporting files.

## Subagents

<<< ../../examples/ai/claude-code/claude/agents/reviewer.md{md}

A subagent in `.claude/agents/<name>.md` runs in its **own context window**.
Claude hands it a task, and only its final answer comes back. Use one when the
work would fill the main conversation with things you don't need to keep (a
broad search, reading many files), or when the task should start without the
main conversation's assumptions. A reviewer that hasn't seen you write the code
is more likely to question it.

`tools` (comma-separated) limits what it can do. This reviewer can't edit
files. `model` picks a cheaper or stronger model for the job. Each subagent
starts from zero and has to rediscover the context, so don't use one for
small tasks you could do directly.

## MCP servers

<<< ../../examples/ai/claude-code/mcp.json{json}

The [Model Context Protocol](https://modelcontextprotocol.io) lets a separate
process give Claude new tools. A **stdio** server is a program Claude Code
starts (`command` + `args`). A **remote** server is a URL (`"type": "http"`).
A project's servers go in `.mcp.json` at the repository root, or are added with
`claude mcp add --scope project`. `--scope local` (the default) and `user`
keep them out of the repository.

- `${VAR}` and `${VAR:-default}` are expanded from the environment, so
  `.mcp.json` can be committed **without secrets**. Each person sets
  `DOCS_MCP_TOKEN` themselves.
- Claude Code asks before using a project's `.mcp.json` servers for the first
  time. A cloned repository can't start programs on your machine without you
  approving them.
- Every tool a server offers takes up context, and an MCP server runs with
  whatever access its credentials grant. Give the database server a read-only
  user, not the migration role.
