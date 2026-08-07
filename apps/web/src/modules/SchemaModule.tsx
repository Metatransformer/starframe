import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  api,
  type FieldType,
  type Relation,
  type Trait,
  type TypeField,
  type TypeWithUsage,
} from '../lib/api.js'
import { EmptyState, useUi } from '../lib/ui.js'
import type { WorkspaceData } from '../App.js'

/**
 * THE SCHEMA EDITOR.
 *
 * v0.1 shipped types as template seed data with no way to change them, so the
 * moment your game needed a "Vehicle" you were stuck. Everything here is
 * editable at runtime, including renames — which rewrite every reference that
 * pointed at the old key rather than breaking them.
 *
 * Three orthogonal axes, kept separate on purpose:
 *   group   where it appears in the wiki nav. Presentation only.
 *   traits  what capability it declares, so modules can claim it without ever
 *           naming the type. This is the plugin seam.
 *   roles   who may write it. The ONLY thing that grants permission, and it
 *           lives on the role, not here — this screen edits it by proxy.
 */

const FIELD_TYPES: Array<{ key: FieldType; label: string; what: string }> = [
  { key: 'string', label: 'Short text', what: 'One line.' },
  { key: 'text', label: 'Long text', what: 'A paragraph.' },
  { key: 'markdown', label: 'Markdown', what: 'Formatted prose.' },
  { key: 'number', label: 'Number', what: 'A quantity.' },
  { key: 'boolean', label: 'Yes / no', what: 'A flag.' },
  { key: 'select', label: 'Pick one', what: 'From a fixed list.' },
  { key: 'multiselect', label: 'Pick many', what: 'From a fixed list.' },
  { key: 'ref', label: 'Reference', what: 'Points at one other page.' },
  { key: 'reflist', label: 'References', what: 'Points at several pages.' },
  { key: 'list', label: 'List', what: 'Free-text tags.' },
  { key: 'url', label: 'Link', what: 'An external URL.' },
  { key: 'date', label: 'Date', what: 'A calendar date.' },
  { key: 'color', label: 'Colour', what: 'A swatch.' },
  { key: 'image', label: 'Image', what: 'A single picture.' },
]

const isRefField = (t: FieldType): boolean => t === 'ref' || t === 'reflist'
const hasOptions = (t: FieldType): boolean => t === 'select' || t === 'multiselect'

export function SchemaModule({ pid, data }: { pid: string; data: WorkspaceData }) {
  const [params, setParams] = useSearchParams()
  const selected = params.get('type') ?? ''
  const { attempt, toast } = useUi()

  const [types, setTypes] = useState<TypeWithUsage[]>([])
  const [traits, setTraits] = useState<Trait[]>([])
  const [relations, setRelations] = useState<Relation[]>([])

  const load = useCallback(() => {
    void attempt(async () => {
      const [t, tr, rel] = await Promise.all([api.types(pid), api.traits(), api.relations(pid)])
      setTypes(t)
      setTraits(tr)
      setRelations(rel)
    })
  }, [pid, attempt])

  useEffect(load, [load])

  const type = types.find((t) => t.key === selected) ?? null

  const create = async () => {
    const label = window.prompt('What is this kind of thing called? (singular, e.g. Vehicle)')
    if (!label?.trim()) return
    const made = await attempt(() =>
      api.createType(pid, { key: label.trim(), label: label.trim(), group: 'World' }),
    )
    if (!made) return
    toast(`${made.label} added`)
    load()
    data.reload()
    setParams({ type: made.key })
  }

  return (
    <div className="schema">
      <aside className="schema-nav">
        <div className="strip-head">
          <span className="kicker">Types</span>
          <span className="spacer" />
          <button className="ghost tiny" onClick={() => void create()}>+ New type</button>
        </div>
        {types.map((t) => (
          <button
            key={t.key}
            className={`nav-item ${t.key === selected ? 'active' : ''}`}
            onClick={() => setParams({ type: t.key })}
          >
            <span className="nav-glyph">{t.glyph}</span>
            <span style={{ flex: 1, textAlign: 'left' }}>{t.labelPlural}</span>
            <span className="muted mono">{t.objectCount}</span>
          </button>
        ))}
      </aside>

      <section className="schema-main">
        {!type ? (
          <EmptyState
            title="Define what kinds of things exist"
            what="A type is the shape of a page: its fields, its starting template, the capabilities it declares, and which roles may write it. Every project starts from a template and diverges from there — that divergence is the point."
            cli="starframe type new vehicle"
            action={<button className="primary" onClick={() => void create()}>New type</button>}
          />
        ) : (
          <TypeEditor
            key={type.key}
            pid={pid}
            type={type}
            traits={traits}
            relations={relations}
            allTypes={types}
            roles={data.roles.map((r) => ({ key: r.key, label: r.label }))}
            onChanged={() => {
              load()
              data.reload()
            }}
            onSelect={(key) => setParams({ type: key })}
          />
        )}
      </section>
    </div>
  )
}

function TypeEditor({
  pid,
  type,
  traits,
  relations,
  allTypes,
  roles,
  onChanged,
  onSelect,
}: {
  pid: string
  type: TypeWithUsage
  traits: Trait[]
  relations: Relation[]
  allTypes: TypeWithUsage[]
  roles: Array<{ key: string; label: string }>
  onChanged: () => void
  onSelect: (key: string) => void
}) {
  const { attempt, toast } = useUi()
  const [draft, setDraft] = useState(type)
  const [writeRoles, setWriteRoles] = useState<string[]>(type.writeRoles)
  const [saving, setSaving] = useState(false)

  const dirty =
    JSON.stringify(draft) !== JSON.stringify(type) ||
    JSON.stringify([...writeRoles].sort()) !== JSON.stringify([...type.writeRoles].sort())

  const set = <K extends keyof TypeWithUsage>(key: K, value: TypeWithUsage[K]) =>
    setDraft((d) => ({ ...d, [key]: value }))

  const setField = (index: number, patch: Partial<TypeField>) =>
    setDraft((d) => ({
      ...d,
      fields: d.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)),
    }))

  const save = async () => {
    setSaving(true)
    const saved = await attempt(() =>
      api.updateType(pid, type.key, {
        label: draft.label,
        labelPlural: draft.labelPlural,
        group: draft.group,
        traits: draft.traits,
        glyph: draft.glyph,
        description: draft.description,
        bodyTemplate: draft.bodyTemplate,
        fields: draft.fields,
        writeRoles,
      }),
    )
    setSaving(false)
    if (saved) {
      toast(`${saved.label} saved`)
      onChanged()
    }
  }

  const rename = async () => {
    const next = window.prompt(
      `Rename the key "${type.key}" to what?\n\nEvery reference that points at it — pages, links, cards, prompts, art and role scopes — is rewritten in one transaction. Old refs keep resolving.`,
      type.key,
    )
    if (!next?.trim() || next.trim() === type.key) return
    const result = await attempt(() => api.renameType(pid, type.key, next.trim()))
    if (!result) return
    toast(`Rewrote ${result.objects} pages, ${result.links} links, ${result.cards} cards`)
    onSelect(next.trim())
    onChanged()
  }

  const remove = async () => {
    if (!window.confirm(`Delete the ${type.label} type?`)) return
    const done = await attempt(() => api.deleteType(pid, type.key))
    if (done) {
      toast(`${type.label} deleted`)
      onSelect('')
      onChanged()
    }
  }

  const relationOptions = useMemo(
    () => relations.filter((r) => r.fromTypes.length === 0 || r.fromTypes.includes(type.key)),
    [relations, type.key],
  )

  /**
   * Coin a new relation from inside the field row that needs it.
   *
   * The alternative is a separate vocabulary screen you have to visit first,
   * which means abandoning a half-built field to go declare a word. The
   * vocabulary is still closed — an undeclared relation is still an error — but
   * closing it no longer means someone else had to guess your verbs.
   */
  const coinRelation = async (index: number) => {
    const label = window.prompt(
      'What does this relationship mean, read forwards?\n\ne.g. "attaches to", "reports to", "unlocks"',
    )
    if (!label?.trim()) return
    const inverse = window.prompt(
      `And read backwards, from the other side?\n\ne.g. if "${label.trim()}", then the reverse might be "attachments"`,
      '',
    )
    const made = await attempt(() =>
      api.createRelation(pid, {
        key: label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        label: label.trim(),
        inverseLabel: inverse?.trim() || undefined,
      }),
    )
    if (!made) return
    onChanged()
    setField(index, { relation: made.key })
    toast(`"${made.label}" is now part of this project's vocabulary`)
  }

  return (
    <div className="type-editor">
      <header className="page-head">
        <div className="page-title-row">
          <input
            className="glyph-input"
            value={draft.glyph}
            maxLength={2}
            onChange={(e) => set('glyph', e.target.value)}
            title="Glyph"
          />
          <input
            className="page-title-input"
            value={draft.label}
            onChange={(e) => set('label', e.target.value)}
          />
          <span className="spacer" />
          <button className="ghost" onClick={() => void rename()}>Rename key</button>
          <button className="ghost danger" onClick={() => void remove()} disabled={type.objectCount > 0}>
            Delete
          </button>
          <button className="primary" onClick={() => void save()} disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
        <div className="page-meta">
          <code className="muted">type:{type.key}</code>
          <span className="dim">
            {type.objectCount} page{type.objectCount === 1 ? '' : 's'} · from {type.source}
          </span>
          {type.objectCount > 0 && <span className="dim">delete is blocked while pages use it</span>}
        </div>
      </header>

      <div className="type-grid">
        <div className="panel">
          <div className="kicker panel-head">Naming</div>
          <div className="form">
            <label>
              Plural
              <input value={draft.labelPlural} onChange={(e) => set('labelPlural', e.target.value)} />
            </label>
            <label>
              Nav group
              <input
                value={draft.group}
                list="gs-groups"
                onChange={(e) => set('group', e.target.value)}
              />
              <datalist id="gs-groups">
                {[...new Set(allTypes.map((t) => t.group))].map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <span className="hint dim">
                Just the heading it sits under in the wiki. Grants nothing.
              </span>
            </label>
            <label>
              Description
              <textarea
                rows={2}
                value={draft.description}
                onChange={(e) => set('description', e.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="panel">
          <div className="kicker panel-head">Capabilities</div>
          <p className="hint dim" style={{ padding: '0 10px' }}>
            What this type can do. A module claims a capability — it never names a type — so
            declaring one here is how a type joins a feature without either side importing the
            other.
          </p>
          <div className="checks stacked">
            {traits.map((trait) => (
              <label key={trait.key} className="check">
                <input
                  type="checkbox"
                  checked={draft.traits.includes(trait.key)}
                  onChange={(e) =>
                    set(
                      'traits',
                      e.target.checked
                        ? [...draft.traits, trait.key]
                        : draft.traits.filter((t) => t !== trait.key),
                    )
                  }
                />
                <span>
                  <strong>{trait.label}</strong>
                  <span className="dim"> — {trait.what}</span>
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="panel">
          <div className="kicker panel-head">Who may write it</div>
          <p className="hint dim" style={{ padding: '0 10px' }}>
            This edits the roles' scopes, which is where permission actually lives. Nothing on the
            type itself grants access.
          </p>
          <div className="checks stacked">
            {roles.map((role) => {
              const wildcard = type.wildcardRoles.includes(role.key)
              return (
                <label key={role.key} className="check">
                  <input
                    type="checkbox"
                    checked={wildcard || writeRoles.includes(role.key)}
                    disabled={wildcard}
                    onChange={(e) =>
                      setWriteRoles(
                        e.target.checked
                          ? [...writeRoles, role.key]
                          : writeRoles.filter((r) => r !== role.key),
                      )
                    }
                  />
                  <span>
                    {role.label}
                    {wildcard && <span className="dim"> — writes everything</span>}
                  </span>
                </label>
              )
            })}
          </div>
        </div>

        <div className="panel wide">
          <div className="strip-head">
            <span className="kicker">Fields</span>
            <span className="spacer" />
            <button
              className="ghost tiny"
              onClick={() =>
                set('fields', [
                  ...draft.fields,
                  { key: `field${draft.fields.length + 1}`, label: 'New field', type: 'string' },
                ])
              }
            >
              + Add field
            </button>
          </div>
          {draft.fields.length === 0 && (
            <p className="dim" style={{ padding: '0 10px 10px' }}>
              No fields. The body is still free-form markdown — fields are for the facts you want to
              filter, compare and link on.
            </p>
          )}
          <table className="field-table">
            <thead>
              <tr>
                <th>Label</th>
                <th>Key</th>
                <th>Type</th>
                <th>Details</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {draft.fields.map((field, i) => (
                <tr key={i}>
                  <td>
                    <input value={field.label} onChange={(e) => setField(i, { label: e.target.value })} />
                  </td>
                  <td>
                    <input
                      className="mono"
                      value={field.key}
                      onChange={(e) => setField(i, { key: e.target.value })}
                    />
                  </td>
                  <td>
                    <select
                      value={field.type}
                      onChange={(e) => setField(i, { type: e.target.value as FieldType })}
                    >
                      {FIELD_TYPES.map((t) => (
                        <option key={t.key} value={t.key}>{t.label}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {hasOptions(field.type) && (
                      <input
                        placeholder="option, option, option"
                        value={(field.options ?? []).join(', ')}
                        onChange={(e) =>
                          setField(i, {
                            options: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                          })
                        }
                      />
                    )}
                    {isRefField(field.type) && (
                      <div className="ref-field-config">
                        <select
                          multiple
                          size={3}
                          value={field.refTypes ?? []}
                          onChange={(e) =>
                            setField(i, {
                              refTypes: [...e.target.selectedOptions].map((o) => o.value),
                            })
                          }
                        >
                          {allTypes.map((t) => (
                            <option key={t.key} value={t.key}>{t.labelPlural}</option>
                          ))}
                        </select>
                        <select
                          value={field.relation ?? ''}
                          onChange={(e) => {
                            if (e.target.value === '__new__') void coinRelation(i)
                            else setField(i, { relation: e.target.value || undefined })
                          }}
                          title="Filling this field also writes a real link with this relation"
                        >
                          <option value="">no link</option>
                          {relationOptions.map((r) => (
                            <option key={r.key} value={r.key}>also links: {r.label}</option>
                          ))}
                          <option value="__new__">+ new relation…</option>
                        </select>
                      </div>
                    )}
                    {!hasOptions(field.type) && !isRefField(field.type) && (
                      <input
                        placeholder="help text"
                        value={field.help ?? ''}
                        onChange={(e) => setField(i, { help: e.target.value || undefined })}
                      />
                    )}
                  </td>
                  <td className="field-row-actions">
                    <label className="check" title="Show in lists and previews">
                      <input
                        type="checkbox"
                        checked={Boolean(field.summary)}
                        onChange={(e) => setField(i, { summary: e.target.checked })}
                      />
                      sum
                    </label>
                    <button
                      className="ghost tiny danger"
                      onClick={() => set('fields', draft.fields.filter((_, j) => j !== i))}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="panel wide">
          <div className="kicker panel-head">Page template</div>
          <p className="hint dim" style={{ padding: '0 10px' }}>
            What a new page of this type starts with, so nobody faces a blank box. Use{' '}
            <code>{'{{title}}'}</code>, <code>{'{{date}}'}</code> and{' '}
            <code>{'{{field.key}}'}</code>.
          </p>
          <textarea
            className="mono template-input"
            rows={8}
            value={draft.bodyTemplate}
            placeholder={'## Overview\n\n\n## Details\n'}
            onChange={(e) => set('bodyTemplate', e.target.value)}
          />
        </div>
      </div>
    </div>
  )
}
