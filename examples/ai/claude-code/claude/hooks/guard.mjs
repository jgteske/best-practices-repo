// A PreToolUse hook: Claude Code runs it before every Bash, Read, Edit and Write
// call (see the "matcher" in settings.json), with the call as JSON on stdin.
// check-js: no-run (it reads a tool call from stdin; check.mjs runs it with test inputs)

// #region rules
const RULES = [
  { tool: "Bash", pattern: /\brm\s+-[a-z]*r[a-z]*\s+(\/\*?|~\/?|\$HOME\/?)(\s|$)/, reason: "deletes a home or root directory" },
  { tool: "Bash", pattern: /\bgit\s+push\b.*(--force\b|-f\b)(?!-with-lease)/, reason: "force push; use --force-with-lease" },
  { tool: "Bash", pattern: /\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b/, reason: "pipes a download into a shell" },
  { tool: /^(Read|Edit|Write)$/, field: "file_path", pattern: /(^|\/)\.env(\.[\w-]+)?$/, reason: "touches a .env file" },
];
// #endregion rules

// #region hook
try {
  const call = JSON.parse(await readStdin());
  const value = (rule) => String(call.tool_input?.[rule.field ?? "command"] ?? "");
  const hit = RULES.find((rule) =>
    (rule.tool instanceof RegExp ? rule.tool.test(call.tool_name) : rule.tool === call.tool_name)
    && rule.pattern.test(value(rule)));

  if (hit) {
    // Exit 0 + this JSON: Claude Code blocks the call and shows Claude the reason.
    console.log(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `Blocked by guard.mjs: ${hit.reason}`,
      },
    }));
  }
  // No output: the hook has no opinion, and the normal permission rules decide.
} catch (error) {
  // Any exit code other than 0 or 2 is a *non-blocking* error: the call would go ahead.
  // A guard that crashes must fail closed, so exit 2, which blocks it.
  console.error(`guard.mjs could not check this call: ${error.message}`);
  process.exit(2);
}

async function readStdin() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
}
// #endregion hook
