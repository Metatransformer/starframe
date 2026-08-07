import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceData } from '../App.js'
import { api, type AdoptionResponse, type Rung } from '../lib/api.js'
import { EmptyState, useUi } from '../lib/ui.js'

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
  // adoption number is a number that can disagree with the gate. On Valenfeld
  // that is ~1.6s, which is long enough that a silent screen reads as broken.
  if (scanning && !res) {
    return (
      <div className="stack">
        <Header />
        <p className="dim">Scanning the repo…</p>
      </div>
    )
  }

  if (!res?.linked) {
    return (
      <div className="stack">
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
      <div className="stack">
        <Header />
        <EmptyState
          title="Linked, but not initialised"
          what={`${res.repoPath} has no starframe.json. Run init there — it detects the engine, records your folder structure as it already is, baselines the existing mess and registers the gate. It never moves a file.`}
          action={
            <button className="ghost" onClick={() => void link(null)}>
              Unlink this repo
            </button>
          }
          cli={`starframe init ${res.repoPath}`}
        />
      </div>
    )
  }

  const a = res.adoption
  const governed = a.rungs.filter((r) => r.governed)
  const failing = governed.filter((r) => r.regression > 0)

  return (
    <div className="stack">
      <Header />

      <div className="row" style={{ flexWrap: 'wrap' }}>
        <span className="badge">{a.engineLabel}</span>
        {/* One line, always. A long path used to wrap to three lines and push
            Rescan onto its own row. `direction: rtl` would put the ellipsis at
            the informative end but also renders the path's leading `/` at the
            far right, so the displayed string is subtly not the path. */}
        <span
          className="mono muted"
          title={res.repoPath ?? ''}
          style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {res.repoPath}
        </span>
        <button className="ghost" onClick={load} disabled={scanning}>
          {scanning ? 'Scanning…' : 'Rescan'}
        </button>
        {/* Linking used to be a one-way door: the input only existed in the
            unlinked state, so a typo'd path could be corrected from the API and
            nowhere else. */}
        <button className="ghost" onClick={() => void link(null)}>
          Unlink
        </button>
      </div>

      {/*
        The gate verdict is a BOOLEAN and is stated as one. It is not a summary of
        the ladder below and it is not derived from how many layers are adopted —
        it answers exactly one question: would `git push` go through right now.
      */}
      <div className="panel">
        <div className="row">
          <span className={`dot ${a.green ? 'pass' : 'fail'}`} aria-hidden="true" />
          {/*
            "layer", not "rule". A rung aggregates every rule in its layer, so L7
            failing on both size and placement is ONE red rung and TWO red rules —
            and the first version of this line said "1 rule above baseline" over a
            detail line that said "L7 CODE is 2 above its baseline".
          */}
          <strong style={{ color: a.green ? 'var(--pass)' : 'var(--fail)' }}>
            {a.green
              ? 'The gate is green'
              : `The gate is red — ${failing.length} layer${failing.length === 1 ? '' : 's'} above baseline`}
          </strong>
        </div>
        <p className="dim" style={{ margin: '6px 0 0', fontSize: 12.5, maxWidth: '76ch' }}>
          {a.green
            ? `${a.grandfathered} grandfathered violation${a.grandfathered === 1 ? '' : 's'} sit under the committed baseline. They never fail a push, and they never disappear from this screen either.`
            : failing.map((r) => `${r.label} is ${r.regression} above its baseline.`).join(' ')}
        </p>
      </div>

      <div className="ladder">
        {a.rungs.map((r) => (
          <RungRow key={r.layer} rung={r} />
        ))}
      </div>

      <p className="muted" style={{ margin: 0, fontSize: 12, maxWidth: '76ch' }}>
        Every number above is a count in that layer's own units — never a score and never a
        percentage. Adopting all nine layers is the destination, not the pass mark: a project
        that adopts L0 and nothing else is a correctly configured project.
      </p>
    </div>
  )
}

function Header() {
  return (
    <>
      <h1 style={{ margin: 0 }}>Adoption</h1>
      <p className="dim" style={{ marginTop: 0, maxWidth: '72ch' }}>
        Which layers of this game are governed, and what the rest currently cost. Adopt a
        layer and its existing mess is grandfathered at today's count — new mess is not.
      </p>
    </>
  )
}

function RungRow({ rung }: { rung: Rung }) {
  const state = rung.governed ? 'governed' : rung.implemented ? 'open' : 'soon'

  return (
    <div className={`rung ${rung.governed ? 'governed' : ''} ${state === 'soon' ? 'soon' : ''}`}>
      <span className={`tick ${rung.governed ? 'governed' : ''}`} aria-hidden="true" />
      <span className="rung-layer">{rung.label}</span>
      <span className="rung-what" title={rung.what}>
        {rung.what}
      </span>

      {/*
        The price column. `clean` is the ONLY place this screen says something is
        finished, and it says it about one governed rule at zero — never about
        the project. A rung with nothing to price shows an em dash rather than a
        0, because "0" here would read as "nothing wrong" when the truth is "we
        have not looked".
      */}
      <span
        className={`rung-amt ${rung.amount === null ? '' : 'price'} ${rung.clean ? 'clean' : ''}`}
      >
        {rung.clean
          ? 'clean'
          : rung.amount === null
            ? '—'
            : `${rung.amount.toLocaleString()}${rung.regression > 0 ? ` (+${rung.regression})` : ''}`}
      </span>

      {/* Never colour alone: the state is spelled out in words in this column. */}
      <span className={`rung-state ${rung.governed ? 'governed' : ''}`}>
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
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) onSubmit()
      }}
    >
      <input
        style={{ flex: 1, minWidth: 260 }}
        placeholder="/Users/you/your-game"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Absolute path to the game repo"
      />
      <button className="primary" type="submit" disabled={!value.trim()}>
        Link repo
      </button>
    </form>
  )
}
