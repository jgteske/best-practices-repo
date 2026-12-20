---
name: release-notes
description: Draft release notes from the commits since the last tag. Use when the user asks for release notes, a changelog entry, or "what changed since the last release".
allowed-tools: Bash(git describe *) Bash(git log *) Read
---

# Release notes

1. Find the last tag: `git describe --tags --abbrev=0`.
2. List the commits since it: `git log <tag>..HEAD --oneline --no-merges`.
3. Group them by type, following `references/categories.md`. Skip `chore:` and `ci:`.
4. Write one line per user-visible change, in the past tense, and link the pull request.
5. Show the draft. Don't write it to a file or create a tag unless asked.
