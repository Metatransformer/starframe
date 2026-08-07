# Starframe

**The engine compiles your game. The framework authors it.**

A convention-first, plugin-based framework for AI-assisted game development, and the
designer's control surface over it. Runs locally, on the desktop, or in the cloud from
one codebase.

Engine-agnostic by design: Godot, three.js, Phaser, Unity and Unreal are compile
targets, not hosts.

---

## Status

**v0.1 — the shell.** The kernel, the store abstraction, and three modules run today:
the wiki, the art studio, and the agent kanban. On top of them, an MCP server over the
whole surface and a chat bar in the studio that drives it. See `docs/designs/` for the
strategy and engineering plans, and [TODOS.md](TODOS.md) for what is deliberately not
built and what is weaker than it looks.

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

The database defaults to `~/.starframe/starframe.db`. Override with `STARFRAME_DB`, or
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
a complete Starframe project, not a crippled one. Modules connect through declared kinds
and edges, never through imports.

**The kernel is genre-free.** It knows that things have ids, kinds, fields and edges. It
does not know what a character is, that games have levels, or that art comes before code.
Every one of those is a declaration in a template you can edit or replace.

| Package | What it is |
|---|---|
| `packages/db` | TypeORM entities and the SQLite/Postgres DataSource. The only place that knows which database it is. |
| `packages/core` | Domain services: graph, board, prompts, hats, scope enforcement, audit. |
| `packages/api` | Express 5 server. The same file runs in dev, in Electron, and in the cloud. |
| `packages/mcp` | MCP server over the whole surface — graph, board, hats, art. What agents talk to. |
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

## Agents

There is one agent surface, and it is MCP. `packages/mcp` publishes every operation
the studio can perform — query, mutate, board, hats, art — as typed tools over stdio.
The studio's chat bar is one client of that server, not a privileged one.

That is the whole design. Adding a tool to `packages/mcp/src/tools.ts` reaches the
studio panel, a terminal `claude`, and Claude Desktop with no second edit — because
there is no second implementation.

**A connection is bound to a hat for its life, and the hat is the ceiling.** Every
mutation routes through the same `assertCanWrite` the studio does, so an agent
connected as `art-director` is refused when it tries to write a character, and the
denial is logged as `scope.denied`. There is deliberately no tool that changes the hat.

### From the studio

Open the chat bar on the right (it is there by default; the header `›` collapses it).
It picks up the hat you are wearing in the rail. **Agents & keys** in the rail
configures which bots are available and stores your provider key.

If the Claude Code CLI is on your PATH it is detected automatically and needs no key —
it signs in itself. An Anthropic API key is only needed for the in-process API agent.

### From a terminal, or Claude Desktop

**Agents & keys** prints the exact config for this instance. It looks like:

```json
{
  "mcpServers": {
    "starframe": {
      "command": "node",
      "args": ["<repo>/packages/mcp/dist/server.mjs"],
      "env": {
        "STARFRAME_DB": "~/.starframe/starframe.db",
        "STARFRAME_HAT": "art-director",
        "STARFRAME_PROJECT": "proj_..."
      }
    }
  }
}
```

Run `pnpm build` once so the bundle exists. `STARFRAME_HAT` is optional — omit it for
the project owner's full scope. `STARFRAME_PROJECT` is also optional; without it the
agent calls `project_list` and `project_use` to pick one.

### What is enforced, and what is not

The hat is a **structural** boundary on your game: the database refuses an
out-of-scope write. The confinement of a spawned CLI agent's own filesystem and
shell tools is **best-effort** — see [TODOS.md](TODOS.md), which is worth reading
before you point one at a machine you care about.

---

## Security

The studio's API can start a program on your machine, so it is locked down harder
than a CRUD server would be:

- **Loopback only.** Override with `STARFRAME_HOST` if you know why.
- **Host allowlist**, which is what actually stops DNS rebinding — a rebound page is
  same-origin and sends no `Origin` header, so a CORS check alone would not see it.
- **Origin allowlist**, replacing a permissive `cors()`. Add more with `STARFRAME_ORIGINS`.
- **A per-boot session token**, handed out on `/api/health` and required on every
  mutating request. It changes on restart; the studio re-fetches it silently.
- **`shell: false`** on every spawn, with argv taken from server-side config. There is
  no path from a request body to a command line.
- **A budget cap per hat per day**, enforced before a run starts and ledgered after it
  finishes — including for CLI runs, which report their own cost on exit.

---

## Licence

The convention — the kind schema, the id grammar, the edge vocabulary, the provenance
record — stays MIT permanently. That is the point: an agent with access to your project
needs no API from us, and a format people depend on cannot have a licence that can change.
