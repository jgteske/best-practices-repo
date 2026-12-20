# Injection

Injection happens when untrusted text is placed inside something that gets
*interpreted*: a shell command, a file path, HTML, SQL. Escaping case by case
is easy to get wrong. The reliable fix is to keep data and code in separate
channels: arguments instead of a command string, a resolved and checked path
instead of string joining, text nodes instead of markup.

Example: [`injection.mjs`](https://github.com/jgteske/best-practices-repo/tree/main/examples/web/injection.mjs).
SQL injection, the best-known case, is covered with
[`node:sqlite`](/javascript/sqlite#why-sql-injection) and
[Python's `sqlite3`](/python/sqlite). The rule there is the same: use bound
parameters, never string building.

## Shell commands

<<< ../../examples/web/injection.mjs#command{js}

`exec()` (and `execSync`, and `spawn(..., { shell: true })`) passes **one
string to `/bin/sh`**. Everything in it that the shell treats as syntax, like
`;`, `&&`, `|`, `$(...)` and backticks, is executed. `execFile()` and `spawn()`
without `shell` start the program directly, with the input as one argument in
the `argv` array. No shell ever reads it.

Two things still matter with `execFile`:

- **Option injection.** An argument starting with `-` can still be read as a
  flag (`--output=/etc/...`). Put `--` before user input where the program
  supports it, or check that the input doesn't start with `-`.
- **Don't run an interpreter on the input.** `execFile("bash", ["-c", input])`
  is just `exec` again.

## Path traversal

<<< ../../examples/web/injection.mjs#path{js}

`path.join()` normalises `..` segments. It doesn't stop them leaving the
folder. Resolve the full path, then check where it ended up:
`path.relative(base, target)` must not start with `..` and must not be
absolute (a different drive on Windows). Check the **decoded** path, because
`..%2F` becomes `../` after URL decoding.

If users can create files in that folder, a symlink can still point out of
it. Resolve with `fs.realpath()` before the check. Better still, don't use
user input as a path at all: store uploads under generated ids and keep the
original filename in the database.

## HTML

<<< ../../examples/web/injection.mjs#html{js}

Escape **at output**, for the context you're writing into. HTML-escaping covers
text content and quoted attribute values. It does **not** make a value safe
inside `<script>`, a `style` attribute, or an unquoted attribute, and it does
nothing for URLs. A `javascript:` link has no characters to escape, so check
the parsed scheme against an allow-list.

In practice, let a templating layer escape by default. React's `{value}`,
Vue's <code v-pre>{{ value }}</code> and most server template engines all do.
That leaves you to review only the escape hatches: `dangerouslySetInnerHTML`,
`v-html`, `innerHTML`, `|safe`. If you really must render user-supplied HTML,
run it through a sanitizer such as DOMPurify. Don't write your own regex for
it. A [Content-Security-Policy](./headers-cors-csrf#security-headers-and-a-nonce-based-csp)
is the second line of defence when an escape is missed.
