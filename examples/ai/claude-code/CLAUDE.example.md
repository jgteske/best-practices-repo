# CLAUDE.md

Project instructions for Claude Code, loaded at the start of every session.
Keep it short: every line costs context in every session.

## Commands

- `npm test` - run the unit tests; run them before saying a change is done
- `npm run lint -- --fix` - lint and autofix
- `npm run dev` - start the dev server on http://localhost:5173

## Conventions

- TypeScript strict mode; no `any`, no non-null assertions
- Database access only through `src/db/`; never build SQL with string concatenation
- New endpoints return errors as `application/problem+json`

## Don'ts

- Don't edit `src/generated/`; run `npm run codegen` instead
- Don't commit or push unless asked

@docs/architecture.md
