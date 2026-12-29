# best-practices-repo

A general-purpose documentation repository built with [VitePress](https://vitepress.dev/),
turning plain Markdown files into a static documentation site - the same
role a tool like `pydoc`/Sphinx plays for Python docstrings, but for
hand-written guides.

It currently holds these guides:

- **JavaScript & TypeScript** - one section, grouped by topic, made up of:
  - **[JavaScript & Node.js](docs/javascript)** - the language (values, scope,
    objects, iteration, dates, modules, the event loop), the runtime (the CLI, core
    APIs, streams, HTTP, SQLite, shutdown, and the built-in test runner), and packages
    (publishing, version ranges, and how npm resolves a dependency tree).
  - **[TypeScript Best Practice Patterns](docs/typescript)** - modeling with
    types, generics, classes (fields, `this`, abstract classes, `implements`,
    chaining, mixins), runtime patterns, design patterns built from factory
    functions, schema validation with zod, and what each `tsconfig` strictness
    flag catches.
  - **[React Best Practices](docs/react)** - components, props, hooks and hook
    chaining, reducers, data fetching, forms, rendering, performance, error boundaries,
    events, and component testing.
- **[Python](docs/python)** - the language (values, typing, classes, errors,
  generators), the standard library in practice (asyncio, threads and
  processes, logging, files and paths, dates and time zones, SQLite),
  projects (Poetry, virtual environments, dependencies, modules and namespace
  packages), packaging (building wheels, consuming them from another project,
  CLIs, standalone executables), and workflow (pytest, ruff, mypy, validation
  with pydantic, profiling and caching, Jupyter notebooks).
- **[Linux, Bash & the Terminal](docs/linux)** - everyday commands, pipes and
  text processing, permissions, processes, services, networking, and shell
  scripting.
- **[Git & Collaboration](docs/git)** - the data model (snapshots, branches as
  pointers, the index), the everyday workflow, merging and rebasing, undoing
  mistakes and the reflog, remotes and pull requests, power tools (worktrees,
  cherry-pick, bisect, autosquash, rerere), and repository setup
  (`.gitignore`, `.gitattributes`, hooks).
- **[SQL & PostgreSQL](docs/sql)** - schema design and constraints, `NULL` and
  join pitfalls, window functions, indexes and reading `EXPLAIN`, transactions
  and concurrency (lost updates, `FOR UPDATE`, retries, `SKIP LOCKED`), and
  safe migrations on live tables.
- **[Web Security & APIs](docs/web)** - injection (shell, paths, HTML), password
  hashing and sessions, security headers, CSP, CORS and CSRF, how encryption and
  HTTPS work and running HTTPS for your own sites, and HTTP API design
  (problem+json errors, cursor pagination, idempotency keys, `ETag`/`If-Match`).
- **[CI/CD with GitHub Actions](docs/ci)** - workflow anatomy (triggers, jobs,
  outputs, concurrency), security (least-privilege permissions, SHA pinning,
  script injection, OIDC), matrices, caching and artifacts, and reusable
  workflows.
- **[Servers with Terraform, Ansible & Coolify](docs/servers)** - which tool owns
  which layer, provisioning, OS hardening and patching, deploying with Coolify,
  Docker setups, automating it all with CI/CD, day-to-day operations and backups,
  and a walkthrough for running your own server.
- **[AI Agents](docs/ai)** - setting up Claude Code in a repository
  (`CLAUDE.md`, permissions, a tested guard hook, skills, subagents, MCP), then
  installing Paperclip with Docker, working
  with agents (tasks, instructions, schedules, workspaces), and managing them
  (budgets, security limits, secrets, backups, updates).

Every code sample is backed by a real file under [`examples/`](examples):
TypeScript/TSX examples are `strict`-mode type-checked, the React examples'
component tests are run with Vitest, shell examples are
parsed with `bash -n` and linted with `shellcheck` (and the Git examples are
run, in throwaway repositories), and JavaScript examples are
parsed with `node --check` and then **actually executed**, and Python examples
are executed, type-checked with `mypy --strict`, linted with ruff, and the real
Poetry projects are built and installed, and GitHub Actions workflows are linted
with actionlint (and deliberately broken ones must be rejected), and server
examples are validated and linted (but not applied to a real server), and SQL
examples are run against a real PostgreSQL, proving each claim with assertions - so the
examples in the docs can never silently drift from code that actually works.

## Quick start

```bash
npm install
npm run docs:dev      # local dev server, http://localhost:5173
npm run docs:build    # build the static site to docs/.vitepress/dist
npm run check:snippets # fail on runnable code pasted inline instead of imported from examples/
npm run check:md      # markdownlint over the docs (.markdownlint-cli2.jsonc)
npm run typecheck     # type-check every TypeScript/TSX example under examples/
npm run check:react   # run the React component tests (Vitest + Testing Library, jsdom)
npm run check:bash    # bash -n (+ shellcheck, if installed) over examples/bash
npm run check:js      # node --check, then run every JavaScript (and examples/web) example + node:test
npm run check:python  # run every Python example; + mypy/ruff/pytest/pydantic/poetry when installed
npm run check:actions # actionlint over .github/workflows and examples/github-actions, if installed
npm run check:sql     # run every SQL example against PostgreSQL (PG* env vars), if reachable
npm run check:servers # tofu validate, ansible-lint, docker build over examples/servers, if installed
npm run check         # all of the above, useful as a single CI step
```

## Structure

```
docs/           # published site content (Markdown)
  guide/        # docs about this repo and how to extend it
  javascript/   # JavaScript & TypeScript section: JavaScript & Node.js pages
  typescript/   #   ... TypeScript pages
  react/        #   ... React pages
  python/       # Python guide
  linux/        # Linux, Bash & terminal guide
  git/          # Git & collaboration guide
  ci/           # CI/CD with GitHub Actions guide
  servers/      # Terraform, Ansible & Coolify server management guide
  ai/           # AI agents on a server with Paperclip guide
examples/       # real, checked source backing the docs' code samples
  typescript/   # compiled with tsc --noEmit
  react/        # compiled with tsc --noEmit (react-jsx); *.test.tsx run by Vitest
  javascript/   # parsed with node --check, then executed (incl. node --test)
  python/       # executed, mypy --strict, ruff, pytest; Poetry projects built
  bash/         # checked with bash -n and shellcheck; git/ scripts are also run
  github-actions/ # linted with actionlint; must-fail/ fixtures must be rejected
  servers/      # tofu validate, ansible-lint, docker build; never applied
scripts/        # repo tooling (check-bash.sh, check-js.sh, check-python.sh, check-actions.sh, check-servers.sh)
```

See [`docs/guide`](docs/guide) for how the site is built and how to add new
sections or pages.
