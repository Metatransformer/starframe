import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type AdoptionResponse, type Rung } from '../lib/api.js'
import { EmptyState, useUi } from '../lib/ui.js'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/**
 * ADOPTION — the L0..L8 ladder for the linked game repo.
 *
 * Three rules this screen exists to hold:
 *
 * 1. DEBT IS PRICED, NEVER SCORED. No percentage, no ratio, no progress bar. A
 *    percentage implies a target of 100%, which turns every declined layer into
 *    a red mark — and the entire premise of à la carte adoption is that you may
 *    decline any layer forever. "296 .gd files over 500 lines, ungoverned" is a
 *    fact you can weigh against your afternoon. "33% adopted" is a judgement you
 *    did not ask for and cannot act on.
 *
 * 2. ONE LADDER, NOT TWO LISTS. Ungoverned rungs sit in the same column as
 *    governed ones. An "adopted" table above a "not adopted" table makes the
 *    second one a place you navigate to, and debt you navigate to is debt you
 *    stop seeing.
 *
 * 3. GOVERNED IS A STATUS, SO IT IS --pass, NOT GOLD. Gold is the accent and is
 *    never a status (DESIGN.md). The first cut of this screen ticked governed
 *    rungs in gold and was wrong for exactly that reason.
 */
export function AdoptionModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const { attempt, toast } = useUi()
  const [res, setRes] = useState<AdoptionResponse | null>(null)
  const [scanning, setScanning] = useState(true)
  const [path, setPath] = useState('')

  const load = useCallback(() => {
    setScanning(true)
    void attempt(async () => {
      setRes(await api.adoption(pid))
      setScanning(false)
    })
  }, [pid, attempt])

  useEffect(load, [load])

  const link = async (next: string | null) => {
    const project = await attempt(() => api.linkRepo(pid, next))
    if (project) {
      toast(next ? `Linked to ${next}` : 'Repo unlinked')
      setPath('')
      data.reload()
      load()
    }
  }

  // The scan walks the whole tree on every request — no cache, because a cached
  // adoption number is a number that can disagree with the gate. On a repo the
  // size of Valenfeld that is ~1.6s, long enough that a silent screen reads as
  // broken.
  if (scanning && !res) {
    return (
      <div className="flex flex-col gap-4">
        <Header />
        <p className="text-muted-foreground text-[13px]">Scanning the repo…</p>
      </div>
    )
  }

  if (!res?.linked) {
    return (
      <div className="flex flex-col gap-4">
        <Header />
        <EmptyState
          title="Not linked to a repo"
          what="Adoption is read from the game repo itself — starframe.json and the committed baseline, next to the code they govern. Point this project at that repo to see the ladder."
          action={<RepoInput value={path} onChange={setPath} onSubmit={() => void link(path)} />}
          cli="starframe init /path/to/your/game"
        />
      </div>
    )
  }

  if (!res.adoption) {
    return (
      <div className="flex flex-col gap-4">
        <Header />
        <EmptyState
          title="Linked, but not initialised"
          what={`${res.repoPath} has no starframe.json. Run init there — it detects the engine, records your folder structure as it already is, baselines the existing mess and registers the gate. It never moves a file.`}
          action={
            <Button variant="ghost" size="sm" onClick={() => void link(null)}>
              Unlink this repo
            </Button>
          }
          cli={`starframe init ${res.repoPath}`}
        />
      </div>
    )
  }

  const a = res.adoption
  const failing = a.rungs.filter((r) => r.governed && r.regression > 0)

  return (
    <div className="flex flex-col gap-4">
      <Header />

      <div className="flex items-center gap-2">
        <Badge variant="outline">{a.engineLabel}</Badge>
        {/* One line, always. A long path would otherwise wrap and push the
            buttons onto their own row, so the header jumps between projects. */}
        <span
          className="text-subtle-foreground min-w-0 flex-1 truncate font-mono text-xs"
          title={res.repoPath ?? ''}
        >
          {res.repoPath}
        </span>
        <Button variant="ghost" size="sm" onClick={load} disabled={scanning}>
          {scanning ? 'Scanning…' : 'Rescan'}
        </Button>
        {/* Linking used to be a one-way door: the input only existed in the
            unlinked state, so a typo'd path could be fixed from the API and
            nowhere else. */}
        <Button variant="ghost" size="sm" onClick={() => void link(null)}>
          Unlink
        </Button>
      </div>

      {/*
        The gate verdict is a BOOLEAN and is stated as one. It is not a summary
        of the ladder below and it is not derived from how many layers are
        adopted — it answers exactly one question: would `git push` go through.
      */}
      <div className="border-border bg-card rounded-md border p-3.5">
        <div className="flex items-center gap-2">
          <span
            className="size-[7px] shrink-0 rounded-full"
            style={{ background: a.green ? 'var(--pass)' : 'var(--fail)' }}
            aria-hidden="true"
          />
          {/*
            "layer", not "rule". A rung aggregates every rule in its layer, so L7
            failing on both size and placement is ONE red rung and TWO red rules
            — the first version of this said "1 rule above baseline" over a
            detail line that said "L7 CODE is 2 above its baseline".
          */}
          <strong
            className="text-[13px]"
            style={{ color: a.green ? 'var(--pass)' : 'var(--fail)' }}
          >
            {a.green
              ? 'The gate is green'
              : `The gate is red — ${failing.length} layer${failing.length === 1 ? '' : 's'} above baseline`}
          </strong>
        </div>
        <p className="text-muted-foreground mt-1.5 mb-0 max-w-[76ch] text-[13px]">
          {a.green
            ? `${a.grandfathered.toLocaleString()} grandfathered violation${a.grandfathered === 1 ? '' : 's'} sit under the committed baseline. They never fail a push, and they never disappear from this screen either.`
            : failing.map((r) => `${r.label} is ${r.regression} above its baseline.`).join(' ')}
        </p>
      </div>

      {/* The spine is what makes nine rows read as ONE climb rather than nine
          unrelated rows, which is the whole reason this is a ladder. */}
      <div className="relative pl-3.5 before:absolute before:top-2.5 before:bottom-2.5 before:left-[3px] before:w-px before:bg-[var(--border-strong)] before:content-['']">
        {a.rungs.map((r) => (
          <RungRow key={r.layer} rung={r} />
        ))}
      </div>

      <p className="text-subtle-foreground m-0 max-w-[76ch] text-xs">
        Every number above is a count in that layer's own units — never a score and never a
        percentage. Adopting all nine layers is the destination, not the pass mark: a project
        that adopts L0 and nothing else is a correctly configured project.
      </p>
    </div>
  )
}

function Header() {
  return (
    <div>
      <h1>Adoption</h1>
      <p className="text-muted-foreground mt-1.5 mb-0 max-w-[72ch] text-[13px]">
        Which layers of this game are governed, and what the rest currently cost. Adopt a layer
        and its existing mess is grandfathered at today's count — new mess is not.
      </p>
    </div>
  )
}

function RungRow({ rung }: { rung: Rung }) {
  const state = rung.governed ? 'governed' : rung.implemented ? 'open' : 'soon'
  const faded = state === 'soon'

  return (
    <div className="border-border -ml-3.5 grid grid-cols-[14px_96px_minmax(0,1fr)_120px_118px] items-center gap-3 border-b py-2 pr-2 last:border-b-0">
      <span
        className="size-[7px] rounded-full ring-3 ring-[var(--background)]"
        style={{ background: rung.governed ? 'var(--pass)' : 'var(--border-strong)' }}
        aria-hidden="true"
      />
      <span
        className={cn(
          'font-mono text-[12.5px]',
          rung.governed ? 'text-foreground' : faded ? 'text-subtle-foreground' : 'text-muted-foreground',
        )}
      >
        {rung.label}
      </span>
      <span
        className={cn(
          'truncate text-[12.5px]',
          rung.governed ? 'text-foreground' : faded ? 'text-subtle-foreground' : 'text-muted-foreground',
        )}
        title={rung.what}
      >
        {rung.what}
      </span>

      {/*
        The price column. `clean` is the ONLY place this screen says something is
        finished, and it says it about one governed rule at zero — never about
        the project. A rung with nothing to price shows an em dash rather than a
        0, because "0" would read as "nothing wrong" when the truth is "we have
        not looked".
      */}
      <span
        className={cn(
          'text-right font-mono whitespace-nowrap',
          rung.amount === null ? 'text-[12.5px]' : 'text-[15px]',
          faded && 'text-subtle-foreground',
        )}
        style={rung.clean ? { color: 'var(--pass)' } : undefined}
      >
        {rung.clean
          ? 'clean'
          : rung.amount === null
            ? '—'
            : `${rung.amount.toLocaleString()}${rung.regression > 0 ? ` (+${rung.regression})` : ''}`}
      </span>

      {/* Never colour alone: the state is spelled out in words in this column. */}
      <span
        className="text-right font-mono text-[11px] tracking-[0.08em] whitespace-nowrap uppercase"
        style={{ color: rung.governed ? 'var(--pass)' : 'var(--subtle-foreground)' }}
      >
        {state === 'governed' ? 'governed' : state === 'open' ? 'not adopted' : 'not implemented'}
      </span>
    </div>
  )
}

function RepoInput({
  value,
  onChange,
  onSubmit,
}: {
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
}) {
  // A real <form>, so Enter submits because that is what a form does — not
  // because of a keydown handler that has to be right about `e.key`, about
  // composition events, and about every browser that disagrees.
  return (
    <form
      className="flex w-full items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) onSubmit()
      }}
    >
      <Input
        className="min-w-[260px] flex-1"
        placeholder="/Users/you/your-game"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Absolute path to the game repo"
      />
      <Button type="submit" size="sm" disabled={!value.trim()}>
        Link repo
      </Button>
    </form>
  )
}
