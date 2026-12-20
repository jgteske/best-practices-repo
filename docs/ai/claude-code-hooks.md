# Claude Code Hooks

`CLAUDE.md` is advice: Claude usually follows it, but not always. A **hook**
is a program that Claude Code itself runs at a fixed point, such as before
every tool call, after an edit, or when a session starts. Its exit code or
output decides what happens. Use a hook for anything that must happen
*every time*: blocking dangerous commands, formatting after edits, running a
check before Claude says it's finished.

Example: [`guard.mjs`](https://github.com/jgteske/best-practices-repo/tree/main/examples/ai/claude-code/claude/hooks/guard.mjs),
registered in the [`settings.json`](./claude-code-setup#settings-json-permissions)
on the previous page:

```json
"hooks": {
  "PreToolUse": [
    {
      "matcher": "Bash|Read|Edit|Write",
      "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/guard.mjs\"", "timeout": 10 }]
    }
  ]
}
```

`matcher` is a pattern matched against the tool name. `$CLAUDE_PROJECT_DIR`
is the project root, so the hook works from any working directory.

## A guard hook

<<< ../../examples/ai/claude-code/claude/hooks/guard.mjs#rules{js}

<<< ../../examples/ai/claude-code/claude/hooks/guard.mjs#hook{js}

Claude Code writes the tool call to the hook's stdin as JSON. For
`PreToolUse` that includes `tool_name`, `tool_input` (`{ "command": ... }` for
Bash, `{ "file_path": ... }` for file tools), `cwd`, `session_id` and
`hook_event_name`. What the hook does next decides the outcome:

| The hook... | Result |
| --- | --- |
| exits 0 with no output | no opinion. The normal permission rules decide |
| exits 0 and prints `permissionDecision: "deny"` | the call is blocked, and Claude sees the reason |
| exits 0 and prints `"ask"` / `"allow"` | the user is asked / the prompt is skipped. Your deny and ask rules still apply |
| exits **2** | the call is blocked, and stderr is shown to Claude as the reason |
| exits with anything else | a **non-blocking** error: the call goes ahead |

That last row is why the guard catches its own errors and exits 2. A guard
that crashes on unexpected input would otherwise let every call through.
Security hooks must **fail closed**.

## Testing a hook

<<< ../../examples/ai/claude-code/check.mjs#guard-test{js}

A hook is a program with a defined input and output, so test it like one.
Feed it the JSON Claude Code would send, and assert its decision. Test it
against near misses as well as attacks. `rm -rf ./dist` and
`--force-with-lease` must stay allowed, or the guard just gets in the way and
someone turns it off.

A pattern list is never complete. `rm -rf "$HOME"` with quotes, `find / -delete`
and a script that deletes files all get past this guard. Like
[permission rules](./claude-code-setup#settings-json-permissions), a guard
hook catches mistakes. It doesn't contain an agent that's trying to cause
damage.

## Other useful hooks

| Event | Use it to |
| --- | --- |
| `PostToolUse` with matcher `Edit\|Write` | run the formatter on the edited file, so formatting never comes up in review |
| `Stop` | run the tests when Claude says it's done. Exit 2 with the failures, and Claude keeps working |
| `SessionStart` | print context Claude needs: the current branch, open issues, today's date |
| `UserPromptSubmit` | add context to every prompt, or block prompts that contain secrets |
| `Notification` | send a desktop notification when Claude is waiting for you |

Hooks run with **your** user's permissions, on every matching event, without
asking. Review a hook as carefully as any other script that runs automatically,
especially in a repository you've just cloned.
