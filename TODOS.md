# TODOS

Deferred work with named dependencies. An item here is not dropped — it is blocked on
something stated. If the blocker clears and the item is still not done, that is a decision
someone has to make out loud.

---

## E2 — Mesh pipeline (request → generate → optimize → provenance → engine-importable file)

**Deferred by:** `/plan-ceo-review` 2026-08-07, on dependencies, not on appetite.
**Source:** `~/.gstack/projects/Metatransformer-starframe/ceo-plans/2026-08-07-studio-as-lens.md`

This is the end-to-end scenario the whole plan exists to serve — *"build this quest"* landing
npc + dialogue + concept art + mesh + data files, coherent and provenanced. Deferring it is
the single largest thing this plan does not do, which is why it is written down rather than
quietly reordered.

**Blocker 1 — the graph it hangs off does not exist.**
E2 produces assets attached to `quest`, `character`, `item` and `place` nodes. Those are L1
through L5 kind packs, which the same plan lists as NOT in scope. Slice one is L0 (canon)
only. E2 cannot be built on kinds that have not been declared.

**Blocker 2 — the repo cannot hold the output.**
Per the storage principle, an accepted mesh lands as a file in the game repo. Valenfeld's
`.git` is **17GB** and `assets/**` (8.3GB, 25,598 files) is **not** covered by `.gitattributes`
— LFS covers only `tools/art-studio/public/**` and `feedback/media/**`. Emitting meshes into
that repo without fixing LFS first makes an existing problem materially worse. This is a
prerequisite, not a risk note.

**Five unrescued failure modes** carried over from the plan's registry, all of them
long-running external calls with no rescue path designed. Each must have a rescue, a visible
signal and a log line before E2 ships:

| Failure | Currently |
|---|---|
| provider timeout | silent |
| provider returns 4xx/5xx | silent |
| job runs twice | duplicate assets, no dedup key |
| budget cap exceeded mid-job | **silent overspend** |
| optimize pipeline fails | silent |

`Asset.provenance.costUsd` and `Card.budgetUsd` / `spentUsd` already exist in
`packages/db/src/entities/` and are the natural mitigation for the overspend row, but nothing
enforces them mid-job today.

**Unblocks when:** L1–L5 kind packs are declared **and** `assets/**` is under LFS in the
target repo.

**Prior art to port when it does:** Valenfeld `optimize_models.py`, the `/ingest` route,
`meshy/jobs`, and the `data/gen-ledger.jsonl` row shape (328 rows,
`{at, service, op, cost, unit, subject, out}`).
