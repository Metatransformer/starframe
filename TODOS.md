# Known gaps

What is deliberately not built, and what is built but weaker than it looks. Kept
here rather than in a commit message because the second list is the one that
matters: a limitation nobody wrote down gets re-discovered as a bug.

---

## The confinement of a CLI agent is best-effort, not a sandbox

**This is the most important line in this file.**

Two different boundaries are at work when you chat with a CLI agent, and only one
of them is real:

| Boundary | Mechanism | Strength |
|---|---|---|
| What it may write to your **game** | `assertCanWrite` in the write path | **Structural.** The database refuses it. No prompt, no flag, no config can widen it. |
| What it may do to your **machine** | `--disallowedTools` on the spawned CLI | **Best-effort.** A denylist by name. |

The second is a denylist because no allowlist is expressible: `--allowedTools`
grants permission, it does not remove tools, and `--permission-mode manual` still
auto-approves several built-ins. This was measured, not assumed — with `Monitor`
missing from the deny list, an agent asked to run `whoami` found it and ran the
command. `Monitor` is on the list now; the next tool with a shell in it will not
be, until someone notices.

The mitigations that ARE in place: a fresh empty temp cwd, `shell: false`, no
path from a request body to argv, `--strict-mcp-config`, `--disable-slash-commands`,
and a hard `--max-budget-usd`. They narrow the surface; they do not close it.

**If you need a real boundary, run the CLI agent in a container or a VM.** The
API agent (`anthropic`) has no such gap: it runs in-process and can call nothing
but the Starframe tools.

---

## `scope.read` and `scope.call` are declared but not enforced

`HatScope` has four fields. Two are live:

- `write` — enforced by `assertCanWrite` at every mutation. Real.
- `spend` — enforced by `assertWithinBudget` before a run and `recordSpend`
  after it. Real, per hat, per UTC day, with a card cap on top.
- `read` — **referenced nowhere.** Every hat can read the whole graph.
- `call` — `assertCanCall` exists and has **zero call sites.** Per-tool scoping
  (e.g. "the marketing hat may not call `graph_delete_node`") is not wired.

`call` is the one worth doing next: it would let a hat be narrowed to read-only
tools without inventing a second scope model. It is a one-line addition at the
top of the MCP tool dispatcher plus a per-tool scope key.

---

## Deferred, with reasons

- **Chat transcripts are not persisted.** Reload the studio and the conversation
  is gone; the *work* survives, because the work is graph rows and activity rows.
  Persisting chat would mean a new entity, a new surface, and a retention story
  — worth doing when someone wants to resume a conversation, not before.
- **Streamable-HTTP MCP transport.** stdio is what `claude`, `codex` and Claude
  Desktop all consume, so it covers every client that exists today. HTTP matters
  when Starframe is hosted and an agent is elsewhere.
- **`codex` is wired but unverified.** The TOML MCP config and the argv are
  written from its `--help`; its event stream is normalized as plain text rather
  than parsed, so tool calls will not appear as rows. It is flagged `untested`
  in Settings rather than hidden, because "we have not run this" is a different
  claim from "this does not work".
- **The DESIGN.md reskin.** `apps/web` still uses hand-written CSS rather than
  shadcn/Tailwind/Radix. The *token values* were corrected in this change — the
  surround is now truly achromatic (`R=G=B`), gold `#E8B54A` is the accent and no
  longer doubles as a status, `--work` moved from amber to cyan `#4CB8E8`, and
  radius is 4px. The component migration in DESIGN.md's migration map is not done.
- **Departure Mono is not installed.** DESIGN.md specifies it for the Overworld
  register, which does not exist yet. IBM Plex Mono is used throughout the
  Workbench, which is correct for the Workbench.

---

## Smaller things

- **One agent run per project, globally.** The cap is a module-level `Map` in the
  API process, so it does not survive a restart and does not coordinate across
  replicas. Correct for a local studio; wrong the moment there are two servers.
- **`deleteCard`, `deletePrompt` and `deleteProject` take no `Actor`.** They are
  not exposed as MCP tools, so no agent can reach them, but they are the only
  mutations left without a scope check. `removeEdge` had the same gap and was
  fixed in this change.
- **The Anthropic price table is hard-coded.** `packages/api/src/agents/anthropic.ts`
  carries per-million-token prices. An unknown model falls back to the most
  expensive row, so the ledger over-charges rather than under-charges — but the
  numbers go stale and nothing tells you when.
- **`synchronize: true`.** No migrations yet, by design at v0.1. This must be
  turned off before a version ships to anyone.
