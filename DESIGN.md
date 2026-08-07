# Design System — Starframe

> One system, two registers. Read this before making any visual or UI decision.
> Created 2026-08-07 by `/design-consultation`.

---

## Product Context

- **What this is:** A convention-first, plugin-based framework for AI-assisted game development, plus the designer's control surface over it. *The engine compiles your game. The framework authors it.*
- **Who it's for:** Indie game developers and small studios already using AI agents to build games. Technical, opinionated, allergic to enterprise-SaaS blandness.
- **Space:** Not Meshy/Tripo (asset generators that own no project data). The peers are World Anvil, LegendKeeper and Obsidian — tools that own project data but cannot execute. An executable worldbuilding wiki has no incumbent.
- **Project type:** Two at once — a dense desktop/web control surface, and a public marketing + docs + world-explorer surface.
- **Reference:** [pickaxe.co](https://pickaxe.co) — for the display-type voice (Hoss Sharp) and the appetite for constructed, game-flavoured vector art. **Not** for its colour palette.

---

## The two registers

The whole system turns on one decision: **the studio is a frame around the user's art, so it stays quiet; the storefront is where the art is the product being sold, so it gets loud.**

| | **Workbench** (studio) | **Overworld** (storefront) |
|---|---|---|
| Surfaces | Hats, wiki/graph, kanban, art studio, review queue, ledgers, 3D viewers | Marketing, docs, public world explorer, game showcase |
| Mode | Dark, achromatic | Light, warm newsprint |
| Density | Compact — 28px controls, 13px text | Comfortable — 96–128px section rhythm |
| Illustration | None (except 16px stroke-only hat icons) | Full Cartridge plate system |
| Radius | 4px | 10px cards, full pills |
| Reads as | A modern shadcn app | A 1983 game manual on a modern press |

Implemented as **one** shadcn component library with a `data-register` attribute on `<html>`. Never two component sets.

---

## Aesthetic Direction

- **Workbench:** Industrial / utilitarian. Decoration level **minimal** — typography and structure do all the work.
- **Overworld:** Retro-print. Decoration level **expressive** — but print-retro (halftone, off-register colour), never pixel-nostalgia retro.
- **Layout:** Hybrid — grid-disciplined in the studio, editorial in the storefront.
- **Mood:** Precision instrument in the hand; arcade cabinet on the shelf.

---

## Typography

All faces are OFL 1.1 and **self-hosted**. No CDN — a desktop app that needs the network to render text breaks on a plane.

| Role | Face | Delivery | Rationale |
|---|---|---|---|
| **Display** (both registers) | **Gabarito** 600/700 | `@fontsource-variable/gabarito` | The free face closest to pickaxe's Hoss Sharp: geometric skeleton, tall x-height, flat cut terminals, faintly 70s. The only element present in both registers — which is what makes them read as one company. |
| **UI + body** | **Geist** 400/500/600 | `@fontsource-variable/geist` | The "modern app" read. Excellent at 13px in dense panels. `tabular-nums` everywhere. |
| **Mono / data** | **Geist Mono** 400/500 | `@fontsource-variable/geist-mono` | Node ids, kinds, predicates, `.gse` edges, seeds, diffs, CLI. |
| **Prose** | **Newsreader** 400/500 + italic | `@fontsource-variable/newsreader` | Wiki node bodies and docs only. Lore should read like lore, not like a form field. |
| **Retro accent** | **Departure Mono** | vendored woff2 (OFL) | **Overworld only.** Kickers, stamps, plate captions, card numbers, code-block labels. |

### Departure Mono — hard rules

It is a bitmap face and it mushes off-grid.

- Renders at **11px or 22px only** — exact bitmap multiples.
- Uppercase, `letter-spacing: 0.12em`.
- `-webkit-font-smoothing: none; font-smooth: never;`
- Never a sentence. Never body text. Never inside the Workbench.

### Scale — Workbench (14px base, dense)

| Token | Size / LH / Tracking | Face |
|---|---|---|
| `h1` | 22 / 1.20 / -0.01em | Gabarito 600 |
| `h2` | 16 / 1.30 | Gabarito 600 |
| `h3` | 13 / 1.40 | Geist 600 |
| `ui` | **13 / 1.35** | Geist 400 — the workhorse, every control and list row |
| `body` | 14 / 1.50 | Geist 400 |
| `small` | 12.5 / 1.45 | Geist 400 |
| `kicker` | 11 / 1.0 / 0.14em UC | Geist Mono 500 |
| `data` | 12.5 tabular | Geist Mono 400 |
| `prose` | 15.5 / 1.70 | Newsreader 400 |

**Control height is 28px, not shadcn's 36px.** Use `size="sm"` everywhere; it is one token change, not a fork.

### Scale — Overworld (17px base, generous)

| Token | Size / LH / Tracking | Face |
|---|---|---|
| `hero` | clamp(32, 4.4vw, 52) / 1.00 / -0.035em | Gabarito 700 |
| `display` | 40 / 1.05 / -0.025em | Gabarito 700 |
| `h3` | 24 / 1.20 / -0.015em | Gabarito 600 |
| `lede` | 19 / 1.55 | Geist 400 |
| `body` | 17 / 1.60 | Geist 400 |
| `docs prose` | 18 / 1.70 | Newsreader 400 |
| `stamp` | 11 or 22 / 1.10 / 0.12em UC | Departure Mono |

Measure caps at **68ch**. Prose columns cap at 68ch in both registers.

**`font-variant-numeric: tabular-nums` on every number that stacks vertically** — spend, calls, durations, node counts, versions, budgets. Non-negotiable in a product with a cost ledger.

---

## Color

**Approach: restrained.** One accent plus four semantic status hues. Everything else is neutral.

### The structural rule

**The accent is never a status.** Gold means *Starframe itself* — a link, a primary action, the logo, an active tab, the live tile. It never means running, passing, failing or blocked. A user learns "gold = I can act on this, colour = the machine is telling me something" in about four seconds, and it never breaks.

### Workbench (dark) — truly achromatic

`R = G = B` exactly. Any tint in the surround shifts the perceived hue of every thumbnail, render and viewport on screen. A gallery paints its walls neutral for the same reason.

```css
:root[data-register="workbench"] {
  --background:        #0A0A0A;   /* shadcn --background */
  --card:              #141414;   /* --card, --popover   */
  --muted:             #1C1C1C;   /* --muted, elevated   */
  --art-mat:           #1A1A1A;   /* the ONLY surface art may sit on */
  --border:            #262626;   /* --border, --input   */
  --border-strong:     #333333;

  --foreground:        #EDEDED;   /* 16.9:1 */
  --muted-foreground:  #A1A1A1;   /*  7.7:1 */
  --subtle-foreground: #737373;   /*  4.2:1 — decorative / disabled ONLY */

  --primary:           #E8B54A;   /* 10.5:1 */
  --primary-foreground:#1A1305;   /*  9.8:1 on primary */
  --ring:              #E8B54A;
}
```

### Overworld (light) — warm newsprint

```css
:root[data-register="overworld"] {
  --background:        #F4EFE6;   /* newsprint */
  --card:              #FFFAF1;   /* cream     */
  --muted:             #E9E1D3;
  --border:            #D8CDBB;
  --rule:              #171412;   /* full-ink hairlines & plate strokes */

  --foreground:        #171412;   /* 16.0:1 — warm black, NEVER #000 */
  --muted-foreground:  #6B6156;   /*  5.3:1 */

  --primary:           #171412;   /* the CTA is ink, not gold */
  --primary-foreground:#FFFAF1;

  --gold:              #E8B54A;   /*  1.7:1 — MARKER ONLY, never text */
  --gold-text:         #8A6218;   /*  4.8:1 — links, small text, icons */

  --art-mat:           #1A1A1A;   /* art still hangs on grey, even here */
}
```

### Status — four, one meaning each

| Token | Hex | Meaning | On `#0A0A0A` |
|---|---|---|---|
| `--pass` | `#4ADE80` | validators green, gate accepted | 11.4:1 |
| `--fail` | `#F0564A` | gate rejected, over budget | 5.8:1 |
| `--working` | `#4CB8E8` | an agent is running | 8.8:1 |
| `--blocked` | `#A78BFA` | waiting on a human | 7.3:1 |

Status colours are **never** used as chrome — only dots, borders on the specific element, and text on the specific value.

> **Changed from the previous palette:** `--work` moved off amber `#d9a441` to cyan `#4CB8E8`. Amber is now the brand accent, and a status colour that collides with the accent stops meaning anything.

### Art display rules — both registers

This is where the achromatic constraint earns its keep.

- Thumbnails, contact sheets and three.js viewports sit on `--art-mat` `#1A1A1A`, with a **1px `--border`** frame and a minimum **24px gutter**.
- Selection is a **2px gold outline offset 4px *outside*** the frame, so it never touches the pixels. No glow, no shadow, no coloured overlay.
- Border radius on an image never exceeds **4px**.
- **No saturated fill within 120px of a displayed asset.** Gold lives in the rail, the header and buttons — not on the wall beside the picture.
- **On Overworld:** the frame is paper, but any surface actually showing the author's art drops to `--art-mat` and full-bleeds. The hard cut between paper and grey is the point, not a bug.

---

## The illustration language — "Cartridge"

Constructed vector plates that look printed in the back of a console manual, then redrawn on a modern grid. **Overworld only**, with one exception noted below.

Every asset is drawn from **Starframe's own nouns**: node, edge, kind, hat, card, cartridge, contact sheet, gate, tile, artifact, world plate. Never generic AI iconography.

### Construction rules

Tight enough to hand to an agent or a contractor verbatim.

| Rule | Spec |
|---|---|
| **Canvas** | Icons authored at 480×480, scenes at 1600×900. |
| **Grid** | Every vertex snaps to a **4px grid** at 1×. No off-grid points, ever. This is what produces the constructed, tile-assembled quality. |
| **Projection** | Two modes, no third. **Ortho elevation** (dead-on flat) for single objects and 24px icons. **Dimetric 2:1** — receding edges at exactly **26.565°**, no vanishing point, no horizon, no foreshortening — for scenes and anything spatial. |
| **Angles** | Every diagonal is 15°, 30°, 45° or 26.565°. Nothing else. Every arc is a circular arc — no freehand béziers, no hand-drawn jitter. |
| **Stroke** | One weight per tier: 1.5px @24, 2px @48, 3px @480 canvas. Outer silhouette may go to 4.5px for figure/ground. `linecap: butt`, `linejoin: miter`. Butt + miter is what reads cut-and-assembled rather than soft. |
| **Corners** | **3–4px chamfer — a 45° cut, never a radius.** The chamfer is the signature shape and it also appears in the logo. Rule: *machines get chamfers, creatures get radii.* Nothing gets both. Circles are the only exception. |
| **Fill** | Flat only. Zero gradients, anywhere, forever. Max **three values per object**: base, shade, highlight. Light source fixed at **315° (upper-left)** — shade planes are always bottom and right, consistently across every asset, or the set falls apart. |
| **Palette** | Max **5 swatches per asset**, drawn only from the plate below. |
| **Elevation** | No blur, no `filter`, ever. To lift something: a hard offset shadow, flat `--rule` at 12%, offset 6px/6px, sharp edge. Assets sit directly on paper; never inside a card. |
| **Budget** | ≤40 paths for an icon, and it must still read at 32px. If it needs more, it is a scene, not an icon. Scenes ≤200 paths. |

### The two print tricks

This is what makes it retro rather than merely flat. Both are cheap; both must be applied consistently or they read as bugs.

1. **Halftone.** One SVG `<pattern>` — 4px dots or lines on an 8px grid, in the shade colour at ~8% ink. Applied to **at most one region per asset**, always a shade region, never a highlight.
2. **Off-register.** Exactly **one** colour plate per illustration is offset **+2px x, +2px y** from its stroke outline, as if the press misregistered. Use it on the gold element. This single translate does more work than any other rule here.

### Fixed palette

Ink `#171412` · paper `#F4EFE6` · cream `#FFFAF1` · gold `#E8B54A` · deep gold `#8A6218` · rust `#C4381B` · teal `#2E7D74` · sky `#7FB2C4` · plum `#5B3E6B` · warm grey `#A89C8C`

Never introduce a colour outside this plate.

### Never

No mascot. No people, isometric or otherwise. No purple gradients. No sparkles or "AI shimmer". No glassmorphism. No floating browser-frame screenshots. No three-column icon-card grid.

### Where they're used

- **Marketing hero** — one dimetric world plate: the graph drawn as a game map, chamfered node tiles, right-angle edges, one gold tile for the live card, halftone on the base shadow, the gold plate 2px off-register.
- **The seven hats** — one object plate each. These run down the marketing spine, head each docs section, **and** become the studio rail icons in stroke-only form.
- **Docs** — margin plates at section heads; code blocks get a cartridge-label header with a notch cut in the top-left corner, language name in Departure Mono.
- **World explorer map furniture** — compass rose, scale bar, region markers, faction sigils, biome hatch patterns. This is what makes a published world look *published* rather than like a data dump.
- **Auto box art** — every published world generates a cartridge-box plate: the author's own hero render inset in a printed border, hand-set title block, Departure Mono spine stamp, corner sticker keyed to the world's dominant hue. Costs the author nothing, carries the mark, and it is the object people screenshot and post.
- Empty states, 404, pricing tiers (cartridge-shaped badges, not cards), changelog stamps, OG images.

### The one exception inside the Workbench

Each plate has a **stroke-only monochrome variant** — 1.5px, `currentColor`, no fill, no halftone, no off-register, 16×16 on a 2px grid. These are the hat icons in the rail. That is the entire retro footprint inside the studio, and it is the same drawing, undressed.

---

## Spacing

- **Base unit:** 4px
- **Scale:** 2 · 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96
- **Workbench:** compact. Uses 4–16 almost exclusively. Rows 28px, control padding 6–10px.
- **Overworld:** comfortable. Starts at 24. Section rhythm 96–128px.

---

## Layout

- **Approach:** hybrid — grid-disciplined Workbench, editorial Overworld.
- **Max width:** Workbench fills the window; prose caps at 68ch. Overworld caps at 1180px, hero copy at 26ch.
- **Radius:** `--radius: 4px` in Workbench (shadcn `0.25rem`). 10px cards and full pills in Overworld. **Chamfers only in illustration and the logo — never on interactive controls.**
- **Marketing page structure:** a single left-aligned narrative spine — one column, one persistent tick-marked ink rule running the page height, telling the chronology of a real project. **No feature grid.** Grids invite skimming and skimmers leave; a spine also structurally forces every beat to point at something that actually exists.

---

## Motion

**Approach:** minimal-functional in Workbench, intentional in Overworld.

| Where | What |
|---|---|
| Workbench | Three animations, one job each. `arrive` 140ms ease-out on new rows; `pulse` 1.6s on a working dot; 120ms colour transitions. **Nothing else moves.** |
| Overworld | Reveal on plates only — 300ms ease-out, 24px rise. One signature: the hero plate parallaxes ±8px on scroll. That is the entire budget. |
| Easing | enter `ease-out` · exit `ease-in` · move `ease-in-out` |
| Duration | micro 50–100ms · short 150–250ms · medium 250–400ms |
| Focus | 2px gold ring, 2px offset, every interactive element, both registers. |

**Reduced motion removes decoration, never information.** The working dot stops animating but stays cyan, so "an agent is running" is still legible.

---

## The mark

A **gold star inside a frame**. Both halves of the name are in it: the star is the thing you are making, the four corner brackets are the frame you make it in.

- Brackets take `currentColor` at 55% so the mark inherits whichever register it lands in. The star is **always gold** — it is the one place gold is guaranteed, because gold means Starframe itself.
- Wordmark is **Gabarito 600, `-0.02em`**, set solid beside the mark.
- Below ~18px drop the brackets (`frame={false}`) — they turn to mud. The rail uses the bare star at 18px.
- `src/components/logo.tsx` — `<StarMark />` and `<Wordmark />`.

## The front door

The project picker is the **only screen in the studio with no user art on it**, which makes it the only place the illustration voice gets to run at full volume. It carries a 300px hand-drawn band: a dusk sky, billowing canopy, layered ridges and one small figure sitting under a tree, looking up.

This is the **soft** register of the illustration language rather than the constructed one — rounded silhouettes, no strokes, no dimetric grid. *Creatures get radii*, and here everything is a creature. The only straight-edged saturated thing in the frame is the gold star.

Rules that keep it from leaking:
- It lives on the picker and nowhere else. No illustration on any surface that shows the author's work.
- Pure shapes — no raster, no external requests, ~5KB.
- Type sits over the **left third only**, and only the left third is scrimmed; the tree and the figure are laid out clear of it on the right.
- `src/components/hero-scene.tsx`.

---

## Implementation

Stack: **shadcn/ui + Tailwind + Radix** on Vite. Exactly four deviations from stock shadcn dark — panels, dialogs, menus, tables, popovers all stay stock:

1. `zinc` → **truly achromatic** neutrals
2. `--radius: 0.25rem`
3. the font swap
4. 28px control height / 13px UI text (`size="sm"` everywhere)

### Migration map

`apps/web` is currently 10 source files and 246 lines of hand-written CSS. Every existing class has a primitive:

| Current | shadcn |
|---|---|
| `.panel`, `.column`, `.card` | `Card` |
| `.hat`, `.list-item` | `Button variant="ghost"` + `data-active` |
| `.badge`, `.tag` | `Badge` |
| `.toast` | `Sonner` |
| `.field` | `Label` + `Input` |
| `table` | `Table` |
| `.empty` | small `EmptyState` composition |
| `.btn.primary` | `Button` (primary) |

---

## Decisions Log

| Date | Decision | Rationale |
|---|---|---|
| 2026-08-07 | Initial design system created | `/design-consultation`, with an independent rival direction from a second context. Reference: pickaxe.co (type voice + vector-art appetite only, not colour). |
| 2026-08-07 | One system, **two registers**, one component library | The studio is a frame around the user's art; the storefront is where art is the product. Same fonts and accent, opposite density and saturation. |
| 2026-08-07 | Studio stays **near-stock modern shadcn**; retro lives in logo, marketing, docs, explorer | User directive. Decoration competes with the user's own art and slows an interface people sit in for eight hours. |
| 2026-08-07 | Display face **Gabarito** over Archivo Expanded | Closest free analog to pickaxe's Hoss Sharp, which is the voice actually pointed at. Archivo's variable width axis was the runner-up argument. |
| 2026-08-07 | Accent **gold `#E8B54A`** over flux orange | Reads gold-master / cartridge / arcade; 10.5:1 on the dark studio. Consequence: on paper it can only be a marker (1.7:1), never a fill. |
| 2026-08-07 | Overworld paper **warm newsprint `#F4EFE6`** over neutral | Warm paper is where the print character comes from. Safe only because art always hangs on the `#1A1A1A` mat, never on the paper. |
| 2026-08-07 | `--work` moved off amber to cyan `#4CB8E8` | Amber became the brand accent. A status colour that collides with the accent stops meaning anything. |
| 2026-08-07 | Gold is a **marker, never a button** on Overworld | Measured: gold on newsprint is 1.7:1. Buttons are ink; gold is the highlighter rule, the focus ring and the live tile — so it keeps meaning "this is the live thing". |
| 2026-08-07 | Adopted from the rival direction | Halftone + 2px off-register print tricks; the art-mat reconciliation; 28px/13px studio density; auto-generated cartridge box art for published worlds. |
| 2026-08-07 | Mark is a **gold star in a frame**; wordmark "Starframe" | User directive on the rename. The name is literal, so the mark is literal — and it is the one guaranteed appearance of gold in either register. |
| 2026-08-07 | The **project picker gets a soft illustrated band**; nothing else does | User directive. It is the only studio screen with no user art on it, so it is the only one where illustration cannot compete with the author's work. |
| 2026-08-07 | Hat status `review` maps to `--blocked`, not the accent | The old CSS painted review with the accent. Gold now means Starframe itself and cannot also mean a machine state; `--blocked` already means "waiting on a human", which is exactly what review is. |
| 2026-08-07 | Retained from the previous Workbench CSS | Achromatic surround and its rationale; four status colours with one meaning each; three-animation motion budget; reduced-motion keeps information. |
