# GameStack

**The engine compiles your game. The framework authors it.**

A convention-first, plugin-based framework for AI-assisted game development, and the
designer's control surface over it. Runs locally, on the desktop, or in the cloud from
one codebase.

Engine-agnostic by design: Godot, three.js, Phaser, Unity and Unreal are compile
targets, not hosts.

---

## Status

**v0.1 — the shell.** The kernel, the store abstraction, and three modules run today:
the wiki, the art studio, and the agent kanban. See `docs/designs/` for the strategy
and engineering plans.

---

## Run it

```bash
pnpm install
pnpm dev            # api on :4317, studio on :4316
```

Open http://localhost:4316 and create a project.

```bash
pnpm typecheck      # whole workspace
pnpm build          # bundle the server + build the SPA
pnpm desktop        # build, then launch the Electron app
```

The database defaults to `~/.gamestack/gamestack.db`. Override with `GAMESTACK_DB`, or
point at Postgres with `DATABASE_URL`.

---

## The shape

```
                        ┌──────────── KERNEL ────────────┐
                        │  ids · kinds · nodes · edges   │
                        │  provenance · store · hats     │
                        └───────────────┬────────────────┘
                                        │ kinds + edges only
     ┌──────────┬──────────┬────────────┼───────────┬──────────┬──────────┐
   wiki      levels     assets        board      publish   exporters   agents
```

**Every module is optional and stands alone.** A project with the kanban and no wiki is
a complete GameStack project, not a crippled one. Modules connect through declared kinds
and edges, never through imports.

**The kernel is genre-free.** It knows that things have ids, kinds, fields and edges. It
does not know what a character is, that games have levels, or that art comes before code.
Every one of those is a declaration in a template you can edit or replace.

| Package | What it is |
|---|---|
| `packages/db` | TypeORM entities and the SQLite/Postgres DataSource. The only place that knows which database it is. |
| `packages/core` | Domain services: graph, board, prompts, hats, scope enforcement, audit. |
| `packages/api` | Express 5 server. The same file runs in dev, in Electron, and in the cloud. |
| `apps/web` | Vite + React studio. |
| `apps/desktop` | Electron wrapper. Starts the same server against a local SQLite file. |

---

## Hats

A hat is a **role**, worn by a person or an agent, carrying an enforced permission scope:
which kinds it may write, which tools it may call, and what it may spend.

Enforcement lives in the write path, not in a prompt. An agent wearing the art-director
hat is *structurally incapable* of editing combat systems — the write is refused and the
denial is logged. Prompts are advice; the writer is the law.

That same mechanism is the collaboration model: **inviting a contractor is handing them a
hat.** They get exactly that scope, their work is attributed to it, and revoking it is one
field.

Hats meet on the board. A card names a hat, whoever holds it picks it up, and handoffs
are edges between cards.

---

## Three modules today

**Wiki** — renders whatever kinds your project declares. `[[links]]` in prose become real
edges on save, so backlinks and unresolved references are derived rather than maintained.
Writes carry a revision; a stale one is refused rather than merged.

**Art studio** — a prompt is not a saved string. It is a subject bound to a node and a
style bound to a style-guide node. Edit the style guide and every prompt that cites it
re-composes. Generation runs as a compute plugin, so the host holds the provider keys and
the budget cap, never the plugin.

**Board** — columns are project data, not an enum. Cards carry the four things that make
an agent loop controlled instead of open-ended: a named hat, a reference bar of real
nodes, a termination gate, and a budget cap. `board.next(hat)` is the call an agent makes.

---

## Licence

The convention — the kind schema, the id grammar, the edge vocabulary, the provenance
record — stays MIT permanently. That is the point: an agent with access to your project
needs no API from us, and a format people depend on cannot have a licence that can change.
