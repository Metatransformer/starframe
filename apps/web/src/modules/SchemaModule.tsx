import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, X } from 'lucide-react'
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
import { Cartridge } from '@/components/cartridge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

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

/** Radix reserves '' for "nothing chosen", so "no link" needs its own key. */
const NO_LINK = '__none__'
const NEW_RELATION = '__new__'

const isRefField = (t: FieldType): boolean => t === 'ref' || t === 'reflist'
const hasOptions = (t: FieldType): boolean => t === 'select' || t === 'multiselect'

/** A titled box in the type editor. */
function Panel({
  title,
  action,
  hint,
  className,
  children,
}: {
  title: string
  action?: React.ReactNode
  hint?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={`border-border bg-card rounded-md border p-3 ${className ?? ''}`}>
      <div className="flex items-center gap-2 pb-2">
        <span className="kicker">{title}</span>
        <span className="flex-1" />
        {action}
      </div>
      {hint && (
        <p className="text-subtle-foreground mt-0 mb-2.5 max-w-[68ch] text-[11.5px] leading-snug">
          {hint}
        </p>
      )}
      {children}
    </section>
  )
}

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
    <div className="grid h-full min-h-0 grid-cols-[212px_1fr] gap-4">
      <aside className="border-border flex min-h-0 flex-col gap-1 overflow-y-auto border-r pr-3">
        <div className="flex items-center gap-2 pb-1">
          <span className="kicker">Types</span>
          <span className="flex-1" />
          <Button variant="ghost" size="xs" onClick={() => void create()}>
            <Plus />
            New type
          </Button>
        </div>
        {types.map((t) => (
          <button
            key={t.key}
            type="button"
            data-active={t.key === selected || undefined}
            className="hover:bg-accent/50 data-[active]:bg-accent data-[active]:text-foreground text-muted-foreground flex items-center gap-2 rounded-sm px-1.5 py-1 text-left text-[13px]"
            onClick={() => setParams({ type: t.key })}
          >
            <Cartridge name={t.key} glyph={t.glyph} size={14} />
            <span className="min-w-0 flex-1 truncate">{t.labelPlural}</span>
            <span className="tabular text-subtle-foreground font-mono text-[11px]">
              {t.objectCount}
            </span>
          </button>
        ))}
      </aside>

      <section className="min-h-0 overflow-y-auto pr-1">
        {!type ? (
          <EmptyState
            title="Define what kinds of things exist"
            what="A type is the shape of a page: its fields, its starting template, the capabilities it declares, and which roles may write it. Every project starts from a template and diverges from there — that divergence is the point."
            cli="starframe type new vehicle"
            action={
              <Button size="sm" onClick={() => void create()}>
                New type
              </Button>
            }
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

  const groupListId = `sf-groups-${type.key}`

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Input
            className="size-9 shrink-0 p-0 text-center !text-[18px]"
            value={draft.glyph}
            maxLength={2}
            onChange={(e) => set('glyph', e.target.value)}
            title="Glyph"
          />
          <Input
            value={draft.label}
            onChange={(e) => set('label', e.target.value)}
            className="font-display h-9 max-w-[24ch] !text-[22px] font-semibold"
          />
          <span className="flex-1" />
          <Button variant="ghost" size="sm" onClick={() => void rename()}>
            Rename key
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-destructive"
            onClick={() => void remove()}
            disabled={type.objectCount > 0}
          >
            Delete
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
        <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
          <code className="text-subtle-foreground font-mono">type:{type.key}</code>
          <span className="tabular">
            {type.objectCount} page{type.objectCount === 1 ? '' : 's'} · from {type.source}
          </span>
          {type.objectCount > 0 && <span>delete is blocked while pages use it</span>}
        </div>
      </header>

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel title="Naming">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-[12.5px] font-normal">Plural</Label>
              <Input
                size="sm"
                value={draft.labelPlural}
                onChange={(e) => set('labelPlural', e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-[12.5px] font-normal">Nav group</Label>
              <Input
                size="sm"
                value={draft.group}
                list={groupListId}
                onChange={(e) => set('group', e.target.value)}
              />
              <datalist id={groupListId}>
                {[...new Set(allTypes.map((t) => t.group))].map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <span className="text-subtle-foreground text-[11.5px]">
                Just the heading it sits under in the wiki. Grants nothing.
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-[12.5px] font-normal">Description</Label>
              <Textarea
                rows={2}
                className="text-[13px]"
                value={draft.description}
                onChange={(e) => set('description', e.target.value)}
              />
            </div>
          </div>
        </Panel>

        <Panel
          title="Capabilities"
          hint="What this type can do. A module claims a capability — it never names a type — so declaring one here is how a type joins a feature without either side importing the other."
        >
          <div className="flex flex-col gap-2">
            {traits.map((trait) => (
              <label key={trait.key} className="flex items-start gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-[var(--primary)]"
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
                  <strong className="font-medium">{trait.label}</strong>
                  <span className="text-muted-foreground"> — {trait.what}</span>
                </span>
              </label>
            ))}
          </div>
        </Panel>

        <Panel
          title="Who may write it"
          hint="This edits the roles' scopes, which is where permission actually lives. Nothing on the type itself grants access."
        >
          <div className="flex flex-col gap-2">
            {roles.map((role) => {
              const wildcard = type.wildcardRoles.includes(role.key)
              return (
                <label key={role.key} className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    className="accent-[var(--primary)]"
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
                    {wildcard && (
                      <span className="text-muted-foreground"> — writes everything</span>
                    )}
                  </span>
                </label>
              )
            })}
          </div>
        </Panel>

        <Panel
          title="Fields"
          className="xl:col-span-3"
          action={
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                set('fields', [
                  ...draft.fields,
                  { key: `field${draft.fields.length + 1}`, label: 'New field', type: 'string' },
                ])
              }
            >
              <Plus />
              Add field
            </Button>
          }
        >
          {draft.fields.length === 0 ? (
            <p className="text-muted-foreground m-0 text-[13px]">
              No fields. The body is still free-form markdown — fields are for the facts you want
              to filter, compare and link on.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[18%]">Label</TableHead>
                    <TableHead className="w-[16%]">Key</TableHead>
                    <TableHead className="w-[16%]">Type</TableHead>
                    <TableHead>Details</TableHead>
                    <TableHead className="w-[110px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {draft.fields.map((field, i) => (
                    <TableRow key={i}>
                      <TableCell>
                        <Input
                          size="sm"
                          value={field.label}
                          onChange={(e) => setField(i, { label: e.target.value })}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          size="sm"
                          className="font-mono"
                          value={field.key}
                          onChange={(e) => setField(i, { key: e.target.value })}
                        />
                      </TableCell>
                      <TableCell>
                        <Select
                          value={field.type}
                          onValueChange={(v) => setField(i, { type: v as FieldType })}
                        >
                          <SelectTrigger size="sm" className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {FIELD_TYPES.map((t) => (
                              <SelectItem key={t.key} value={t.key}>
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        {hasOptions(field.type) && (
                          <Input
                            size="sm"
                            placeholder="option, option, option"
                            value={(field.options ?? []).join(', ')}
                            onChange={(e) =>
                              setField(i, {
                                options: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                          />
                        )}
                        {isRefField(field.type) && (
                          <div className="flex flex-wrap items-start gap-2">
                            <select
                              multiple
                              size={3}
                              className="border-input bg-transparent rounded-md border px-1.5 py-1 text-[12.5px] outline-none"
                              value={field.refTypes ?? []}
                              onChange={(e) =>
                                setField(i, {
                                  refTypes: [...e.target.selectedOptions].map((o) => o.value),
                                })
                              }
                            >
                              {allTypes.map((t) => (
                                <option key={t.key} value={t.key}>
                                  {t.labelPlural}
                                </option>
                              ))}
                            </select>
                            <Select
                              value={field.relation ?? NO_LINK}
                              onValueChange={(v) => {
                                if (v === NEW_RELATION) void coinRelation(i)
                                else setField(i, { relation: v === NO_LINK ? undefined : v })
                              }}
                            >
                              <SelectTrigger
                                size="sm"
                                className="w-[200px]"
                                title="Filling this field also writes a real link with this relation"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={NO_LINK}>no link</SelectItem>
                                {relationOptions.map((r) => (
                                  <SelectItem key={r.key} value={r.key}>
                                    also links: {r.label}
                                  </SelectItem>
                                ))}
                                <SelectItem value={NEW_RELATION}>+ new relation…</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                        {!hasOptions(field.type) && !isRefField(field.type) && (
                          <Input
                            size="sm"
                            placeholder="help text"
                            value={field.help ?? ''}
                            onChange={(e) => setField(i, { help: e.target.value || undefined })}
                          />
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1.5">
                          <label
                            className="text-muted-foreground flex items-center gap-1 text-[11.5px]"
                            title="Show in lists and previews"
                          >
                            <input
                              type="checkbox"
                              className="accent-[var(--primary)]"
                              checked={Boolean(field.summary)}
                              onChange={(e) => setField(i, { summary: e.target.checked })}
                            />
                            sum
                          </label>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            className="text-muted-foreground hover:text-destructive"
                            aria-label={`Remove ${field.label}`}
                            onClick={() =>
                              set(
                                'fields',
                                draft.fields.filter((_, j) => j !== i),
                              )
                            }
                          >
                            <X />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Panel>

        <Panel
          title="Page template"
          className="xl:col-span-3"
          hint={
            <>
              What a new page of this type starts with, so nobody faces a blank box. Use{' '}
              <code className="bg-muted rounded-sm px-1 font-mono">{'{{title}}'}</code>,{' '}
              <code className="bg-muted rounded-sm px-1 font-mono">{'{{date}}'}</code> and{' '}
              <code className="bg-muted rounded-sm px-1 font-mono">{'{{field.key}}'}</code>.
            </>
          }
        >
          <Textarea
            className="font-mono text-[12.5px]"
            rows={8}
            value={draft.bodyTemplate}
            placeholder={'## Overview\n\n\n## Details\n'}
            onChange={(e) => set('bodyTemplate', e.target.value)}
          />
        </Panel>
      </div>
    </div>
  )
}
