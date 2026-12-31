# Working on this repo

`ARCHITECTURE.md` explains how the game is built and what comes from the book.

## Commits and pull requests

- Commits are authored and committed by Santtu Nykänen only. Set it in a fresh
  clone before the first commit:

  ```bash
  git config user.name "Santtu Nykänen"
  git config user.email "29153474+cyanidesayonara@users.noreply.github.com"
  ```

- No co-author trailers, no session links, no "Generated with" lines and no AI
  or tool credit in commits, pull requests, code or docs. Some tools add one on
  their own: take it out before committing.
- `python3 tools/attribution.py` checks the whole history. CI runs it, and
  nothing is published while it fails.

## Rules that do not bend

- Names, dialogue and all other game text live in
  `apps/client/public/themes/*.json`, never in TypeScript.
- `packages/shared` stays deterministic and free of DOM, Node and Three.js.
- Keep `base: './'` in the Vite config and do not use `SharedArrayBuffer`.
- The bulletin board stays reachable from the title, the match and the results.
- Do not present something invented as part of the book. List it under
  `meta.houseRules` in the theme.

## Before pushing

```bash
pnpm test && pnpm typecheck && pnpm --filter client build
```
