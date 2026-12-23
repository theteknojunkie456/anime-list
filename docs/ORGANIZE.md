# Organizing index.html (WatchList chat, 2026-12-21)

## What is actually wrong (measured)
- index.html: 31,680 lines, 2.0 MB = ONE 430 KB <style>, ONE 1.5 MB <script>, 65 KB of HTML.
- friends.html is a 2 MB generated twin and sw.js carries a content stamp. Both are committed and rewritten by
  the pre-commit hook on every change to index.html. So any two branches that touch index.html ALSO conflict in
  friends.html and sw.js, even when their edits to index.html do not overlap. That is the real conflict engine,
  and the hook staging them after the fact is why a tree gets left dirty.
- 36 scripts/tests read index.html directly, so index.html must stay a whole, served file.
- Tests run on CI but do not gate the deploy.

## Steps, in order (each one ships on its own, none is a rewrite)
1. Stop committing generated files. friends.html and the sw.js stamp are produced by the deploy job (and by a
   local `node scripts/build-twins.mjs`); .gitignore them. Removes the dirty-tree and the false conflicts.
2. Gate the deploy on the CI suite (needs: tests), after the suite is green.
3. (DONE 2026-12-23) Split the source: src/styles/*.css and src/js/NN-<section>.js cut at the existing section banners, plus
   src/index.template.html. scripts/build.mjs concatenates them into index.html. PROOF OF NO BEHAVIOUR CHANGE:
   the first build must be byte-identical to today's index.html. Tests keep reading the built index.html.
   Needs a freeze window: anyone editing index.html directly while the split lands has to re-apply on src/.
4. Then, and only then, module-level cleanup (dead code, duplicate helpers) one section at a time with tests.

## Working in src/ (since 2026-12-23)
- index.html is built from `src/parts/*` in the order of `src/manifest.json` (34 parts: head, css-NN, markup, js-NN-<first function>, tail).
- Edit the part, then `node scripts/build-index.mjs`; the pre-commit hook does this for you when a part is staged and stages index.html.
- A commit that changes index.html without the matching part is refused; `scripts/src-sync-test.mjs` (in the suite and CI) fails on drift.
- If you edited index.html directly by mistake: find the same lines in `src/parts` (`grep -n`), port the change, rebuild.
- Parts are verbatim slices; line numbers in index.html are unchanged. Tests still read the built index.html.
- Re-cutting from scratch (only if parts are ever restructured): `node scripts/split-index.mjs`.
