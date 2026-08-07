---
authority: current
lane: engineering
reviewed: 2026-08-07
revised: 2026-08-07
review_provenance: self-administered
depends_on: gamestack-framework.md
---
# Engineering Plan: GameStack

Companion to `gamestack-framework.md`. That document decided **what** and **why**.
This one decides **how**.

Revised 2026-08-07 against eight user corrections: YAML over JSON, a flat-file
relational edge language, database-speed reads for agents, every module optional and
standalone, zero opinion about genre or workflow, the wiki demoted from convention to
template, a real wiki editor, and hats promoted from IA to the execution model.

---

## The shape: a small kernel and a set of modules

The single most important constraint added by the corrections is that **people must be
able to take and leave parts.** Someone who wants the kanban and nothing else must get a
complete product, not a crippled one.

```
                        ┌──────────── KERNEL ────────────┐
                        │  ids · kinds · nodes · edges   │
                        │  provenance · index · store    │
                        │  plugin host · hats · CLI/MCP  │
                        └───────────────┬────────────────┘
                                        │ kinds + edges only
     ┌──────────┬──────────┬────────────┼───────────┬──────────┬──────────┐
   wiki      levels     assets        board      publish   exporters   agents
  (+editor) (3D edit)  (pipeline)   (kanban)   (explorer)  (godot/3js) (fleet)
```

**Modules talk to the kernel and to each other's declared kinds and edges. Never to each
other's code.** The levels module can render an asset because `asset:` is a declared kind
with a declared shape, not because it imports the assets module. If the assets module is
not installed, level nodes referencing assets show unresolved references and everything
else works.

**The kernel is genre-free and workflow-free.** It knows that things have ids, kinds,
fields and edges. It does not know what a character is, that games have levels, or that
art comes before code. Every one of those is a kind declaration in a template.

CI enforces this: each module is built and booted against the kernel alone, with no other
module present. A module that cannot boot alone is not a module.

---

## E-1 — Repository layout

```
packages/
  kernel/           ids · kind registry · node & edge model · provenance · schemaVersion
  store/            GraphSource + the three store drivers (files, sqlite, postgres)
  index/            derived index build + query planner + watcher
  plugin-host/      manifest validation · compute runner · UI loader · licence · hats
  plugin-sdk/       types + helpers plugin authors import. No implementation.
  cli/              the `gamestack` binary
  mcp/              MCP server: query + mutate + board + hats
  conformance/      fixture project + assertion runner + level definitions
  py/               pip package: generated JSON Schemas + compute-plugin envelope
apps/
  studio/           Next 15 App Router. Shell + module host. Ships with zero modules.
  explorer/         themeable static publish target for public worlds
modules/
  wiki/  levels/  assets/  board/  publish/  exporters/  agents/
templates/
  rpg-world/  shooter-arena/  tower-defense/   (kinds + folders + hats + board columns)
fixtures/
  conformance-v1/
```

Note what moved: `pack-rpg-world` left `plugins/` and became `templates/rpg-world`,
because it is not a capability, it is a set of declarations. And `modules/` is a distinct
tier from `plugins/` — a module is a first-party unit of product that a user installs or
does not; a plugin is a third-party extension point. Same loading mechanism, different
editorial status.

Tooling: **pnpm workspaces, TypeScript strict, tsup, Vitest, zod.** No Turborepo yet.

---

## E-2 — Two runtimes, one rule

We do not port the 217 Python tools. AD-2's compute-plugin contract makes Python a
first-class plugin runtime, which is most of what that decision buys.

| Concern | Runtime |
|---|---|
| Kernel, store, index, studio, CLI, MCP, exporters | **Node/TS** |
| Geometry, simulation, hydrology, voronoi, Blender | **Python** |
| Mesh/glTF inspection, decimation, atlasing | **Node/TS** |

The rule is **one runtime per concern, never two.** The duplication finding was not "too
much Python", it was "the same job done twice."

Zod is the single source of truth for every schema; **JSON Schema is generated from it at
build time** and shipped in `packages/py` so Python and third-party plugin authors
validate against the same definitions. Two hand-maintained schemas drift within a month.

---

## E-3 — YAML, and where it stops (revised; one-way door)

**YAML for everything a human may edit.** This overrides the previous JSON decision.

| What | Format |
|---|---|
| `gamestack.yml`, kinds, hats, predicates, board columns, module manifests | **YAML** |
| Prose nodes (wiki pages, docs, GDD) | **Markdown + YAML frontmatter** |
| Bulk numeric payloads (heightmaps, meshes, point sets, 50k-vertex geometry) | **compact sidecar**, referenced by path |
| Derived index | SQLite (never hand-edited, never committed) |

YAML for 50k vertices is not editability, it is a 40 MB file nobody opens. The rule is
**YAML up to the point where a human would never edit it by hand**, then a sidecar with a
path reference. A level node is YAML; its terrain buffer is not.

### YAML safety, since it is now the primary format

YAML's implicit typing is a real hazard (`no` parses as `false`, `1.20` loses its zero,
`NO` is a country code in some contexts and a boolean in others). Three mitigations,
all mechanical:

1. **Parse against the schema, not against YAML's guesses.** zod coerces per the kind's
   declared field type, so a field declared `string` is a string regardless of what the
   YAML core schema thought.
2. **`gamestack validate` warns on ambiguous unquoted scalars** in any field whose
   declared type is string. One warning, with the fix.
3. **Everything we write, we quote.** Ids are always quoted on write-back. Round-trip
   through our writer normalizes; hand-edits are accepted as-is and normalized on next
   write.

### Unknown fields survive

**Readers preserve unknown fields verbatim on write-back.** A v0.1 tool editing a v0.2
project does not silently delete what it did not understand. Without this rule,
`schemaVersion` is decoration. This is asserted by the conformance suite at L3.

### ID grammar

```
  kind:namespace/slug          place:towns/eastmarch
  link in prose                [[place:towns/eastmarch]]
  with display text            [[place:towns/eastmarch|the town]]
```

No spaces, ever — which is what makes the edge language below whitespace-delimited and
still unambiguous. Renames append the old id to `aliases`, so **a link never breaks.**

---

## E-4 — The edge language (replaces `relationships.json`)

A single relationships file is the worst artifact you can put in a git repo that several
agents write at once. It is also, as noted, too big. It is cut.

Edges live in `graph/edges/*.gse` — line-oriented, whitespace-delimited, one edge per
line, **structurally identical to a SQLite row**:

```
# graph/edges/character.gse
# subject               predicate    object                    attrs
character:npc/aldric    resides_in   place:towns/eastmarch     since=1204
character:npc/aldric    member_of    faction:merchants-guild   rank=journeyman
character:npc/aldric    knows        character:npc/mira        strength=0.8
```

Maps 1:1 to:

```sql
edges(subject TEXT, predicate TEXT, object TEXT, attrs JSON, src_file TEXT, src_line INT)
```

with indices on `(subject, predicate)` and `(object, predicate)`.

### It is a language, not a dump

The predicate vocabulary is declared, which is what makes it relational rather than a pile
of triples:

```yaml
# graph/predicates.yml
resides_in:
  inverse: residents
  domain: [character]          # which kinds may be the subject
  range:  [place]              # which kinds may be the object
  cardinality: many-to-one
  attrs:
    since: { type: integer, optional: true }
```

`gamestack validate` checks every edge against its predicate: domain, range, cardinality,
attribute types, dangling references. An edge whose predicate is undeclared is an error,
not a shrug. **Inverses are computed by swapping columns at query time, never stored**, so
there is no forward/reverse consistency problem to have a bug in.

### Sharding kills the merge conflict

The file is chosen by the **subject's kind namespace**. An agent wearing the art-director
hat appends to `asset.gse`; one wearing the story hat appends to `character.gse`. They
structurally cannot touch the same file. Within a file, normal operation is **append-only**,
and appended lines merge cleanly in git far more often than edits to a shared object do.

### Two ways to write an edge, one way to read one

Convenience form, inline on the node, for edges authored with the node:

```yaml
# nodes/character/npc/aldric.md frontmatter
links:
  resides_in: place:towns/eastmarch
  member_of:  [faction:merchants-guild]
```

Bulk form, in `.gse`, for generated, imported and high-volume edges. **Both compile into
identical index rows.** They differ in provenance, not in meaning. Authors get ergonomics;
generators get a format that streams.

---

## E-5 — `GraphSource`: async from commit one (one-way door)

```ts
interface GraphSource {
  query(q: Query): Promise<Row[]>              // indexed. never walks a directory.
  read(id: NodeId): Promise<NodeRecord | null>
  write(id: NodeId, node: NodeRecord, ctx: HatContext, expect: Revision): Promise<WriteResult>
  edges(q: EdgeQuery): Promise<Edge[]>
  lock(id: NodeId, holder: Holder): Promise<Lease | Conflict>
  watch(cb: (ev: ChangeEvent) => void): Unsubscribe
}
```

**Every graph call is async even where a driver is synchronous.** Retrofitting async
through a call tree is a fortnight that touches every file, and the cloud tier makes it
non-optional. No code outside `packages/store` calls `fs` or a database against the
project; enforced by `no-restricted-imports` in CI, because this is exactly the rule that
erodes under deadline pressure.

Note `write` takes a `HatContext`. That is E-11's enforcement point, and it is in the
signature from the first commit for the same reason `expect` is.

---

## E-6 — Files or a database? Both, and the split is reads versus writes

The question was: *flat files, or a SQLite/Postgres database the agent can query over MCP,
since the query would be faster?* The query is faster. That is not in dispute, and it is
why **no read in this system ever walks the filesystem.**

```
   AGENT / STUDIO / CLI
        │  reads                          writes │
        ▼                                        ▼
   ┌──────────────┐                    ┌──────────────────┐
   │  INDEX (SQL) │ ◀── incremental ── │  STORE OF RECORD │
   │  ms latency  │      reindex       │                  │
   └──────────────┘                    └──────────────────┘
```

Reads are always SQL against an index. Writes go to the store of record, which then
re-indexes incrementally. **Which store is the record is a deployment choice, not an
architecture.** Three drivers, one interface:

| Mode | Store of record | Index | For |
|---|---|---|---|
| `files` | YAML/Markdown + `.gse` in git | SQLite, derived, gitignored | default. git history, PRs, diffs, offline, agent-editable, no server |
| `sqlite` | SQLite | the same tables | people who do not want a text repo at all |
| `postgres` | Postgres | materialized views | cloud, multi-user, agent fleets |

In `files` mode a write costs a few milliseconds of file IO plus an incremental index
update. That is not the hot path: agents read hundreds of times per write, and every one
of those reads is already a database query. **You do not pay for text on reads.**

`sqlite` mode exists because "everything must be text in git" is itself an opinion, and
the framework is not supposed to have opinions about how people work. `gamestack export
--files` and `gamestack import --files` move between modes losslessly, and the conformance
suite asserts the round-trip.

### Index invariants (`files` mode)

1. Every row carries `src_file`, `src_hash`, `indexed_at`.
2. Writes go store-first, then index. **Never index-first.**
3. `gamestack doctor --verify-index` rehashes every source and reports drift.
4. The studio does an mtime sweep at boot and rebuilds anything stale before serving.
5. A missing or corrupt index is a rebuild, never an error the user sees.

Budget: 10k nodes cold in under 10s, incremental under 50ms per change. SQLite in WAL
mode, FTS5 for search. Three processes (studio, CLI, MCP) share one index file, which is
the concrete reason an in-memory map was never viable.

---

## E-7 — The lock protocol

Concurrent agent writes are the intended operating mode, so this is a core protocol.

```
  acquire   O_EXCL create .gamestack/locks/<urlencoded-id>.lock
            body: { holder, hat, pid, acquiredAt, ttlSeconds: 900 }
  read      node + src_hash
  write     temp → fsync → rename()      (atomic on POSIX; a transaction in sql modes)
  release   unlink
  stale     acquiredAt + ttl < now  ⇒  reclaimable, and the reclaim is logged
```

Two independent guards, because either alone is insufficient. **The lock** stops two
writers interleaving. **The `expect: Revision` hash** stops a writer clobbering a change
made between its read and its write — including one made by a human in an editor, by git,
or by a process that never took the lock.

A revision mismatch is **refused with a conflict. Never last-write-wins.** For agent cards
this surfaces as a card needing a rebase, which is the honest description.

This generalizes `claim_issue.sh`'s atomic fail-closed pattern from cards to nodes, and it
is proven in production.

**Delete with backlinks:** refused by default. `--tombstone` keeps the id resolving and
reports what still points at it. Silent link rot in a graph a stranger later reads is
worse than a refused command.

---

## E-8 — Compute plugins, concretely

```
  host                                     plugin (any language)
  ────                                     ─────────────────────
  stage a temp workspace         ──▶
  write request.yml              ──▶       read request.yml
  exec <cmd> run                            do the work
    --request  <path>                       write into workspace/out/
    --response <path>                       write response.yml
    --callback <url> --token <t>            (optional) POST for generation
                                 ◀──       exit 0
  validate envelope + every file
  copy out/ into the store
  record provenance + cost
```

**The path allowlist is enforced by not handing over the project.** The plugin's cwd is a
staging directory it owns entirely. It never receives a writable path into the project. A
plugin that writes elsewhere writes into a sandbox that is then discarded — stronger than
auditing writes after the fact, and simpler.

**No provider keys, ever.** A plugin needing an image or a completion POSTs to the callback
URL with its per-run token. The host holds the keys, applies the cap, writes the ledger
row, returns the result. The token carries the **hat** (E-11), so the plugin's tool
allowlist and budget are the hat's, automatically. Revoking access is deleting a token.

Verbs: `describe` (cheap, pure, no side effects), `run`, optional `validate`. Failure is a
non-zero exit plus a **structured error as the last line of stderr** — not parsing
free-form output is the difference between an integration that survives a plugin's logging
change and one that does not.

The three LLM failure modes stay distinct through the whole envelope — `malformed`,
`empty`, `refused` — because retry is right for the first and wrong for the others, and
collapsing them makes the host retry a refusal until the budget is gone.

---

## E-9 — UI plugins and modules in the studio

An ESM module default-exporting a `SurfaceDefinition`, loaded in-process:

```ts
export default {
  id: 'com.example.balance-lab',
  hat: 'mechanics',
  routes: [{ path: 'balance', component: BalanceLab }],
  requires: { kinds: ['system:combat'], apiVersion: '1' },
} satisfies SurfaceDefinition
```

In-process means studio privileges, so trust is established at **install time, not call
time**: ed25519 signature, integrity hash in the manifest, explicit one-time confirmation.
First-party modules are signed by the same mechanism as third-party plugins; no special
case, because a special case is how the mechanism rots.

UI plugins get a host `graph` object and **no `fs`, no `net`.**

**The studio shell must never import module-specific code.** Enforced by
`no-restricted-imports` against `modules/*` and by a CI job that boots the shell with zero
modules installed. That job is also the E-10 modularity test, so it earns its keep twice.

---

## E-10 — The modularity contract

Every module must satisfy all five:

1. **Boots alone.** Kernel plus this module, nothing else, and the studio starts.
2. **Declares, never assumes.** Its kinds, edges, predicates, hats and board columns are
   declared data that ship with it, not code branches in the kernel.
3. **Degrades visibly, not silently.** A reference to a kind from an uninstalled module
   renders as an unresolved reference with the module's name and an install command. Not
   a crash, not a blank.
4. **Owns its folders.** Installing creates them; uninstalling offers to remove them and
   never touches anything it did not create.
5. **No cross-module imports.** Cross-module behaviour goes through kinds and edges.

`gamestack init --modules board` gives a project with a kanban, no wiki, no levels, and
nothing broken. `gamestack module add wiki` later brings the wiki in and existing cards
keep working.

This is what "take and leave parts" costs to actually mean: five rules and a CI job per
module, forever. It is worth it, because the alternative is a framework that is only
usable by people who want all of it.

---

## E-11 — Hats are enforced agent roles

Promoted from information architecture to the execution model, per the correction that
this is the strongest idea in the plan.

**A hat is a role, worn by a human collaborator, a local agent, or a cloud agent.** It
carries a lens, a brief, and a permission scope.

```yaml
# hats/art-director.yml
id: art-director
label: Art Director
holder:  { type: agent, model: claude-opus-5 }    # or { type: human, id: … }
scope:
  read:  ["*"]
  write: ["asset:*", "prompt:*", "moodboard:*"]
  call:  ["gen-image", "tripo", "decimate"]
  spend: { usd_per_card: 2.00, usd_per_day: 25.00 }
brief: hats/art-director.md
```

### Enforcement is structural, not conversational

`GraphSource.write` takes a `HatContext` and checks the target kind against `scope.write`
**before touching the store**. The plugin callback token carries the hat and checks
`scope.call` and `scope.spend`. An art-director agent is therefore *structurally incapable*
of editing `system:combat` — not discouraged from it by a prompt, not audited after the
fact. Prompts are advice; the writer is the law.

This is what makes a fleet of agents safe to run unattended, and it is the same mechanism
that makes outsourcing safe: **inviting a contractor is handing them a hat.** They get
exactly that scope, their writes are attributed to it, and revoking it is one line.

### Hats working together

Hats meet on the board. A card names a hat; whoever holds it picks it up; a handoff is an
edge from one card to the next with the receiving hat named. The producer hat is the only
one that may create and route cards, which is what makes it the orchestrator rather than
another peer. Multi-hat work is therefore visible as a graph of cards rather than hidden
inside one agent's context, which is the whole difference between the controlled gauntlet
loop and the uncontrolled one.

Hats are declared data, so a template ships a hat set and a project can define its own.
Nothing in the kernel knows there are seven.

---

## E-12 — The board is a first-class module

Project management moves up to match. **Cards are nodes** (`card:` kind), so they live in
the graph, link to the nodes they concern, and are queried like anything else.

```yaml
# nodes/card/0412-eastmarch-market-district.yml
kind: card
hat: level-designer
column: ready
reference: [asset:concept/eastmarch-market-01, doc:design/town-density]
gate: { validators: [layout-check, evaluate], accept: auto }
budget: { usd: 1.50 }
```

Columns are declared per project in `board/columns.yml` — nothing hardcodes
Backlog/Ready/In progress, because that is a workflow opinion.

MCP surface, which is the "what's my next task" call agents actually make:

```
board.next({ hat })      → the highest card this hat may take, respecting blocked_by
board.claim({ id })      → lock protocol, atomic, fail-closed
board.update({ id, … })  → progress, cost, artifacts produced
board.handoff({ id, to_hat })
```

Dependencies are edges (`blocks` / `blocked_by`), so the board's ordering logic is a graph
query rather than a scheduler. Humans and agents share one board; there is no agent board
and human board, because the moment there are two, they diverge.

---

## E-13 — The wiki module and its editor

The wiki is now **a module and a template**, not the convention. `characters`, `factions`,
`quests` and `lore` are `templates/rpg-world`. A shooter installs the wiki module and
declares `weapon`, `loadout`, `map-pool`; a tower defense declares `tower`, `wave`,
`path`. The module knows how to render, link, search and edit *declared kinds*. It knows
nothing about elves.

**The editor is in scope.** Tiptap (ProseMirror) over Markdown, with:

- `[[` autocomplete over the index, resolving ids and aliases as you type
- a backlinks panel, computed by swapping edge columns
- node embeds that render another node inline, live
- edge editing in the frontmatter panel, writing the E-4 inline form
- **lossless Markdown round-trip**, asserted in the conformance suite at L3

Round-trip fidelity is the hard part and the reason it is a conformance assertion rather
than a hope: an editor that quietly reformats every file it opens makes git history
useless, and git history is the reason the default store is text.

---

## E-14 — Licence checks are offline

Premium modules and plugins carry a signed licence file, verified locally against a
bundled public key. **It never phones home for local use.** A framework that stops working
on a plane is a framework people stop using, and an offline check is not meaningfully
weaker against a determined bypasser.

---

## E-15 — The conformance suite is the spec

`fixtures/conformance-v1/` is small, complete and deliberately awkward: unicode in ids, an
alias chain, a tombstone, a node with 200 backlinks, an edge that violates its predicate's
cardinality, a YAML field that looks like a boolean but is declared a string, a level with
a failing validator, and an unknown future field that must survive round-trip.

| Level | Claim | Assertion |
|---|---|---|
| **L1 Read** | I can parse this project | every node and edge parses; counts match; unknown fields visible |
| **L2 Resolve** | I understand the graph | link resolution, aliases, inverses and backlinks match the reference set exactly |
| **L3 Write** | I can author into it | round-trip with zero semantic diff, **including unknown fields and Markdown formatting** |
| **L4 Export** | I can target an engine | every declared entity appears in the output; the manifest matches |

Plus a fifth, added by E-6: **store round-trip.** `files → sqlite → postgres → files`
produces an identical graph. If that ever fails, the three-mode promise is a lie.

`gamestack conform --reader <cmd>` verifies a third party's claim. The suite doubles as
plugin-author documentation: a spec nobody reads is a spec, a spec you run is a contract.

**Never assert on generated prose.** Assert on schema validity, validator verdicts, link
resolution and file presence. A test that pins an LLM's wording fails on Tuesday for no
reason and trains everyone to ignore red.

---

## E-16 — What we test, and what we exercise instead

**Earns automated tests** — the conformance suite (it *is* the spec), the lock protocol
(concurrency bugs are invisible by hand), hat scope enforcement (a permission bug is a
silent breach), schema migrations (a bad one corrupts other people's projects), the
Markdown round-trip, exporter golden files, and the error registry rows.

**Exercised by hand and reported** — every studio surface, the wiki editor, the 3D editor,
the review queue, the import flow, the publish dry-run, and an actual agent fleet working
an actual board.

**Explicitly not built** — a coverage-driven unit suite over the graph layer, snapshot
tests of React components, a regression test per fixed bug.

---

## E-17 — Cutover sequence

One module in flight. Every milestone ends with Valenfeld consuming the extracted package
and **the original being deleted**, because an extraction that leaves the original has not
extracted anything.

| # | Milestone | Extracts | Valenfeld proof | Deletes |
|---|---|---|---|---|
| **M0** | kernel + store(files) + index + cli | — (new) | `gamestack validate` runs green over `data/world` | nothing yet |
| **M1** | studio shell + module host + hats | — (new) | shell boots with zero modules; hats declared and enforced | — |
| **M2** | wiki module + editor | `lore.ts`, `data.ts`, `whereUsed.ts`, wiki routes | the Valenfeld wiki is served and edited in the studio | art-studio wiki routes |
| **M3** | plugin host, both classes | — (new) | an existing Python tool runs as a compute plugin | the bespoke invocation path |
| **M4** | board module | `claim_issue.sh`, `brief.py`, board #7 | an agent claims and completes a real card over MCP | the shell scripts |
| **M5** | levels module | `launch_partition.py`, `launch_hydrology.py`, `compile.py`, `evaluate.py` | Valenfeld regenerates a zone through the plugin, gates pass | `tools/layout`, `tools/world` |
| **M6** | exporters + conformance | Godot writer, three.js viewer | the Godot exporter passes L4 on real data | ad-hoc export scripts |
| **M7** | publish + explorer + showcase | dual-posture tree, `deploy-public.sh` | the Valenfeld public world is served by the explorer | the bespoke deploy path |

M0–M3 cannot be reordered: the kernel precedes everything, hats must exist before agents
write anything unattended, and the plugin host must exist before the levels module or that
code lands in core and never leaves.

The board moved ahead of levels (it was M5, now M4) because project management was called
out as huge and because every later milestone is easier to run when the work itself is on
the board.

**Rollback** per milestone is `git revert` of the shim commit; Valenfeld keeps a tagged
pre-cutover commit until the next milestone starts. Never `git checkout` a shared file to
undo a cutover — revert surgically.

---

## E-18 — `schemaVersion` policy

Semver on the convention, independent of package versions.

| Change | Bump |
|---|---|
| New optional field, new kind, new predicate, new constraint | **minor** |
| Removed or renamed field, changed semantics, changed id grammar, changed edge format | **major** |

Readers **refuse** a major above their own, naming both versions and the upgrade command.
Readers **accept** a minor above their own, warn once, and preserve unknown fields verbatim
(E-3). `gamestack migrate` is one-directional, writes a backup first, and refuses on a
dirty tree. There is no downgrade path and there will not be one — downgrade migrations
are where data loss lives.

---

## Open questions, decided later

- **Watcher on large trees.** `fs.watch` recursion is unreliable on Linux at scale. Ships
  with chokidar and a polling fallback.
- **Studio boot model.** Bundled standalone Next build versus a dev-server-shaped process
  changes install size a lot. Decided at M1.
- **Explorer static export ceiling.** A 10k-node world as static HTML is large. The publish
  contract is designed so adding an optional runtime later is invisible to authors.
- **`.gse` versus a columnar format at very high edge counts.** A million-edge project will
  want something else. The predicate schema makes that swap mechanical.

---

## Reversibility

| Decision | Reversibility | Note |
|---|---|---|
| E-3 YAML + Markdown formats | **1/5** | in the wild the moment anyone authors a project |
| E-5 async `GraphSource` + `HatContext` in the signature | **1/5** | retrofitting either touches every file |
| E-4 edge language | **2/5** | third parties will write `.gse` readers |
| E-8 compute contract | **2/5** | third-party plugins depend on the envelope |
| E-11 hat scope enforcement point | **2/5** | moving it later means auditing every write path |
| E-10 modularity contract | 3/5 | cheap now, expensive once modules exist that violate it |
| E-6 three store drivers | **4/5** | the interface is the constant; drivers swap |
| E-17 cutover order | 5/5 | resequence freely after M3 |

The five at 1/5 and 2/5 are what an outside voice should attack.

---

## Review provenance

Self-administered. Codex is unavailable (out of credits, user directive 2026-08-02) and
this session's operator configuration prohibits subagent dispatch, so the adversarial pass
was a deliberate cold re-read rather than an independent context. That is a weaker
guarantee and is stated rather than implied. This revision incorporates eight user
corrections, four of which reversed decisions in the first draft: JSON→YAML,
wiki-as-convention→wiki-as-module, hats-as-IA→hats-as-enforced-roles, and
files-only→three store drivers.
