# Design pass: refinement, not redesign

2026-12-09. The owner's verdict: "i think it looks rlly good its just that it can be
better". So this pass keeps WatchList's look, themes and layout. It finds the places
where the same decision was made several slightly different ways, and makes it once.

`DESIGN.md` is the system. This file is the work list against it. Nothing here adds a
new visual direction; where the two disagree, `DESIGN.md` wins and this file is wrong.

Numbers below were measured from `index.html` on 2026-12-09 (stylesheet = everything
above `<body>`). Line numbers drift; the greps are given so they can be re-run.

## 1. What already works, and must be protected

These are the house style. A polish step that weakens one of them is a regression.

- **The two faces.** Bricolage Grotesque for titles, heads and numbers; Manrope for
  everything else. The wordmark's 800/400 split is the logo.
- **Colour comes from the art.** The ambient tint behind the top of the page is taken
  from the cover you are looking at. It is not a decorative wash and it stays.
- **Posters as prints.** Small covers at 6px corners, full-bleed art as a soft frame.
- **The radius scale** 2 · 6 · 10 · 14 · 18 · 26 · 99 and **the type steps**
  10 · 12 · 13 · 15 · 17 · 21 (+ display). All but 26 of roughly 1,090 size and
  corner declarations are on them.
- **One accent, for action.** Flat `--a` with `--aFg`; no gradient buttons.
- **Themes and the user's own hue**, including Retro. Every step below must hold in
  every theme, not only the default.
- **Sentence case.** Caps only on true badges.
- **The layout.** Header, search with the Anime/Manga switch, filter row, shelves,
  bottom bar with the + key. No screen is being rearranged.
- **Feather icons, no emoji in chrome**, press feedback on `:active` (123 rules).

## 2. Where it is inconsistent (the evidence)

What makes a decided screen read as generated is rarely a bad choice. It is the same
choice made five ways. Ranked by how much each is noticed.

### 2.1 Spacing has no scale (most noticed)

Corners and type were put on a scale; spacing never was.

| Property | Distinct px values | Most used |
|---|---|---|
| `gap` | 16 | 8 (74), 10 (49), 6 (47), 7 (40), 12 (31), 5 (28), 9 (25), 11 (12) |
| `padding` | 34 | 12 (82), 10 (68), 11 (65), 9 (63), 14 (63), 8 (57), 13 (50), 18 (45), 7 (36) |
| `margin` | 17 | 2, 18, 4, 10, 14, 16, 12, 6, 8, 9 |

5, 6, 7, 8, 9, 10 and 11 are all in heavy use as gaps. A 1px difference between two
neighbouring rows is too small to be a decision and large enough to make edges miss.
This is the same finding `DESIGN.md` made about 11/11.5/12/12.5 type, one property over.

Also: **306 lines** of markup and templates carry an inline `style=` with a size,
margin or padding (first at 5961, 5983, 5986, 6130, 6140, 6223). Those are spacing
decisions no rule owns, so no audit sees them.

```
grep -c 'style="[^"]*\(font-size\|margin\|padding\)' index.html
```

### 2.2 Depth: three tokens exist, most shadows ignore them

`--elev-raise`, `--elev-float`, `--elev-overlay` are defined at lines 121–123.
Of 166 `box-shadow` declarations, **27** use a token or `none`; **139 are typed out by
hand** (first at 207, 249, 402, 404, 536, 625, 655, 718). Many sit on a surface that
already has a border and a different background, which is three separators doing one
job.

```
grep -n 'box-shadow:' index.html | grep -v 'var(--elev\|none' | wc -l
```

### 2.3 Motion: 21 durations, no easing tokens

`.15s` (74), `.16s` (50), `.12s` (35), `.14s` (26), `.18s` (23), `.2s` (17) are all the
same job: a control answering a touch. There are 74 hand-written `cubic-bezier(...)`
and no `--ease-*` variable. Nothing looks wrong on its own; together the interface
answers at six slightly different speeds.

### 2.4 Type: the steps hold, the details around them do not

- **20 sizes off the steps** remain: 11px (2194 `.kit-mirror span`), 14px (4727),
  19px (5618), 22px (3938 `.log-ep`), 27px (1937 `.sv-heronum .v`), 30px (5045), plus
  12.5, 16, 24. (16px on `input` at 168 is deliberate: it stops iOS zooming.)
- **Weight is top-heavy.** 800 ×231, 700 ×135, 600 ×52, 400 ×3. When more than half of
  all text is the heaviest weight, weight stops ranking anything; size has to do all
  the work and the page reads loud.
- **50 distinct `letter-spacing` values** and **12 line-heights** (1.4, 1.45, 1.5, 1.55,
  1.6, 1.62 all on body copy).
- **31 `text-transform:uppercase` rules** against a rule of caps on badges only
  (557, 874, 888, 2019, 2030, 2453 …). Some are badges; each needs checking.

### 2.5 Colour roles

- **157 distinct hex colours** in the stylesheet (299 uses). Themes define tokens;
  hand-typed hexes do not follow a theme or the user's hue.
- **De-emphasis by opacity, eleven ways:** .45, .5, .55, .6, .7, .72, .75, .8, .9.
  There are text tokens (`--t1/--t2/--t3`) for exactly this.
- **Pills: 93** `border-radius:99px`. A pill says "filter, status or count". Used on
  panels and buttons too, it stops meaning anything.

### 2.6 Six corners off the scale

1458 `.hdr-title::after` 1px (the logo dot: keep, it is the mark), 3931 `.log-back`
12px, 3964/3973 13px and 16px, 5275 `.pop-seg` 11px, 5602 22px.

### 2.7 States

- 83 `:hover` rules, 13 `@media (hover:hover)` blocks. Any hover rule outside a block
  sticks after a tap on a phone. Needs a per-rule check.
- 21 `:focus-visible` rules for well over a hundred kinds of control.
- Disabled, loading and empty states are styled case by case; there is no one rule.

### 2.8 Seen on the rendered home screen (390px, 2026-12-09)

- Search panel, filter panel, messy-names bar, cloud-code banner and "Start your list"
  are five bordered boxes in a column before the first show.
- Nested boxes: the filter chips sit in a tinted row inside a bordered panel.
- Title page: the status buttons, a chip row and the action row are three rows of
  small rounded rectangles in three different treatments.

## 3. The system: finish what DESIGN.md started

Additions only. Each is a token set so the next person picks from a list.

**Spacing: 2 · 4 · 6 · 8 · 12 · 16 · 20 · 24 · 32.** As `--s1`…`--s9`.
Snap rule: 5→4 or 6 by neighbour, 7→8, 9/10/11→8 or 12 (whichever its siblings use),
13/14/15→12 or 16, 18→16 or 20, 22→20 or 24, 26→24. No value moves more than 2px, so
nothing reflows; the gain is that edges in a column land on the same line.
Three named uses: inside a control (8/12), between items in a group (8), between
groups (16/24). Page gutter stays 18 → 16 or 20: decide once, in the render window.

**Radius:** unchanged. 2 · 6 · 10 · 14 · 18 · 26 · 99.

**Type:** unchanged steps 10 · 12 · 13 · 15 · 17 · 21 + display 26 · 34 · 46.
Add the missing halves of the system:
- weight roles: **800** page and section heads, the wordmark, big numbers; **700**
  card titles and button labels; **600** everything else. Target: 800 under a third.
- line-height: 1.2 display, 1.35 titles, 1.5 body. Three values.
- tracking: −0.045em heads, −0.02em titles, 0 body, +0.06em caps badges. Four values.

**Colour roles** (already in the tokens; the rule is to use them):
- text: `--t1` content, `--t2` supporting, `--t3` meta. No opacity for de-emphasis.
- surface: page, panel, raised. One step apart each.
- line: one hairline colour.
- `--a` accent: things you press and things that are selected. Nothing decorative.
- status colours: only on status.
- art-derived tint: ambient only.
Hand-typed hexes move to the nearest token unless they are art (logo, retro bezel).

**Elevation rule.** A surface gets exactly one separator from the page: a hairline
*or* a background step *or* a shadow.
- flat (in the page): hairline or background step, no shadow
- `--elev-raise`: a control that lifts (the + key, a dragged card)
- `--elev-float`: menus, toasts, popovers
- `--elev-overlay`: sheets and dialogs
Every raw `box-shadow` becomes one of the three or goes.

**Motion.** `--dur-press:120ms` (touch feedback), `--dur-move:200ms` (things that
change place or size), `--dur-sheet:340ms` (sheets and pages). `--ease-out` for
entrances and feedback, `--ease-in-out` for things already on screen. Reduced-motion
keeps opacity, drops travel.

**States, one rule each:** hover only inside `(hover:hover) and (pointer:fine)`;
pressed = scale .97 at `--dur-press`; focus-visible = 2px `--a` ring, 2px offset, on
every interactive element; disabled = `--t3` text, no shadow, no opacity trick.

## 4. Fix list

Each item is small, has a check, and is done in the render window with a before and
after at 390px in the default theme, one light theme and Retro. Ranked by how much it
is noticed. Do not batch across groups: one group, capture, compare, commit.

### A. Whole app (mechanical; biggest return)

1. Add `--s1…--s9`, `--dur-*`, `--ease-*` tokens. *Check: tokens exist; no visual change.*
2. Snap `gap` to the scale. *Check: `gap` distinct values ≤ 7; screenshots differ by ≤ 2px per edge.*
3. Snap `padding` to the scale. *Check: distinct ≤ 9.*
4. Snap `margin` to the scale. *Check: distinct ≤ 9.*
5. Replace hand-typed shadows with the three tokens or `none`. *Check: raw count 139 → 0 outside art (logo, retro).*
6. Collapse press/hover transitions to `--dur-press`, movers to `--dur-move`, sheets to `--dur-sheet`. *Check: distinct durations ≤ 5.*
7. Move the 20 off-step sizes onto the steps (leave `input` 16px). *Check: `smoke.mjs` size rule passes with no exceptions list.*
8. Fix the five off-scale corners (not the logo dot). *Check: `smoke.mjs` radius rule.*
9. Line-height to three values, tracking to four. *Check: counts.*
10. Opacity de-emphasis → `--t2`/`--t3`. *Check: no `opacity:.4–.8` on text rules.*
11. Every `:hover` inside a hover media block. *Check: grep outside blocks = 0.*
12. One focus ring rule covering all controls. *Check: tab through home, title page, a sheet.*
13. Extend `audit-visual.mjs`/`smoke.mjs` to fail on off-scale spacing, raw shadows and off-token durations, so it holds.

### B. Home

1. Weight: shelf heads 800, card titles 700, counts and meta 600. *Check: squint test, heads are the first thing read.*
2. The banner stack: at most one banner above the first shelf; the rest queue. (`nudgeHTML()` already gates itself: change the queue, not the call.) *Check: fresh device shows one.*
3. Filter row: chips sit directly in their bar, not in a tinted row inside a bordered panel. *Check: one separator around the row.*
4. Header: six buttons at one size and gap at every width from 360 to 430. *Check: wordmark and dot never clip (fixed for 390 on 2026-12-09; verify 360).*
5. Search bar and Anime/Manga switch share one baseline and one height. *Check: measured.*
6. Card: title, meta line and progress bar on the spacing scale; progress bar flat, 2–3px, square ends. *Check: against DESIGN.md "Bars".*
7. Empty and loading states for a shelf use one pattern. *Check: offline launch.*

### C. Title page

1. One treatment for the three button rows: status (selected = accent), actions (neutral), chips (not buttons, so not button-shaped). *Check: only pressable things look pressable.*
2. Facts list (`Studio`, `Remaining`, `Last watched`): key column one width, values aligned. *Check: measured left edges.*
3. Primary button is the only filled accent on the screen. *Check: count of accent fills = 1.*
4. Spacing between groups is one value (24), inside groups one value (8 or 12).
5. Film pages: verify the 2026-12-09 wording change renders with no empty gaps where the counter was.

### D. Sheets (Add, Settings, Import, Sources, When did I watch it?, Jellyfin)

1. Remove inline `style=` spacing in sheet markup in favour of three utility classes (stack-8, stack-12, stack-24). *Check: inline count 306 → under 60.*
2. One sheet header: handle, title at 17/800, one action on the right, same paddings.
3. One input style and one button style per sheet; the new Jellyfin and Letterboxd blocks were written with inline margins and need this first.
4. Settings rows: one row height, icon column one width, chevrons aligned.
5. Field labels sentence case, 13/700; help text 12/600 `--t3`.

### E. Stats, Friends, For You, Schedule

1. Same shelf-head and card rules as Home.
2. Big numbers: display size, tabular figures, unit in `--t3` at 13.
3. Friends hub: recommendation rows use the same row as Settings and the picker.

### F. Lock, Join, Onboarding

1. One card, one field, one primary button; secondary links as text, not pills.
2. Onboarding illustration blocks on the radius and spacing scale.

### G. Motion details (last, because least noticed)

1. Sheets and their scrim move together; content inside fades in the same family.
2. Tab switch settle (already 160ms): confirm it matches `--dur-move`.
3. Number changes (counts, progress) tick with tabular figures, no layout shift.
4. Nothing animates on a keyboard action or on every render.

## 5. How to verify, per group

`scripts/audit-visual.mjs` before and after; captures at 390×844 of the screens the
group touched, in default, a light theme and Retro; `sh scripts/suite.sh --ci`. A
group ships only if the audit's distinct-value counts went down and no capture shows
a moved edge of more than 2px that was not intended.

## Sources

Starting points were this project's own rules: FridgeKeeper `AGENTS.md` §5 (the tells:
a gradient because flat felt plain; a badge and a pill on every number; a new size,
weight or radius per block; accent everywhere; library defaults nobody looked at),
the `ui-not-ai-looking` note, and `DESIGN.md`.

Outside reading (search summaries only; the articles themselves were not read in
full, so nothing here leans on a specific claim from them):

- Rakesh Mondal, "Why your SaaS UI looks AI-generated": https://www.saasui.design/blog/saas-ui-looks-ai-generated
- Kosta Canatselis, "Spot the slop: a UI designer's guide to fixing AI defaults": https://world.hey.com/kostac/spot-the-slop-a-ui-designer-s-guide-to-fixing-ai-defaults-4c448c9c
- "How to de-slopify your designs", UX Collective: https://uxdesign.cc/how-to-de-slopify-your-designs-4c40c57c1dc9
- Expo, "How to apply professional design principles in AI app development": https://expo.dev/blog/how-to-apply-professional-design-principles-in-ai-app-development
- Notes on *Refactoring UI* (hierarchy from weight and colour before size; constrained scales; shadows as elevation; fewer borders): https://rjseymour66.github.io/webdev/refactoring-ui/
- Duolingo, core tabs redesign: https://blog.duolingo.com/core-tabs-redesign
- MetaCTO, "Vibe design rescue" (weights, colours and spacing varying with no governing system): https://www.metacto.com/case-studies/wellness-app-redesign

What they agree on, and what this pass takes from them: the fix is a system, not a
restyle. Constrain spacing, type, weight, radius, shadow and colour to short lists;
rank with weight and colour before size; remove any border, shadow or tint that is not
grouping something; keep the one thing that is yours.
