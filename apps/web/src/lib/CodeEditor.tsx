import { useEffect, useRef } from 'react'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import {
  HighlightStyle,
  StreamLanguage,
  bracketMatching,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

/**
 * The code editor.
 *
 * CodeMirror 6 rather than Monaco: Monaco is 5MB and arrives with its own
 * design system — its own greys, its own fonts, its own idea of what a control
 * looks like — and the Workbench would visibly become "an app with VS Code
 * pasted into it". CodeMirror is a few hundred KB of primitives with no opinion,
 * which means the editor below is styled from Starframe's own tokens and reads
 * as one surface with the rail beside it.
 *
 * Notably absent: autocomplete and a language server. Neither is what makes this
 * useful — the agent writes the code, and this is where you read it, correct one
 * number, and press Play. Adding an LSP would be building a worse Godot editor
 * next to the real one.
 */

/**
 * GDScript, tokenised by hand.
 *
 * There is no Lezer grammar for GDScript, and the tempting shortcut — use the
 * Python one, it's close enough — highlights `func`, `signal`, `onready` and
 * every type hint as plain identifiers, which is most of what a GDScript file
 * is. A stream tokeniser is 60 lines and gets the keywords that actually
 * appear in the code an agent writes.
 */
const KEYWORDS = new Set([
  'if', 'elif', 'else', 'for', 'while', 'match', 'break', 'continue', 'pass', 'return',
  'class', 'class_name', 'extends', 'is', 'in', 'as', 'and', 'or', 'not', 'self', 'super',
  'signal', 'func', 'static', 'const', 'enum', 'var', 'breakpoint', 'preload', 'await',
  'yield', 'assert', 'void', 'PI', 'TAU', 'INF', 'NAN',
])
const CONSTANTS = new Set(['true', 'false', 'null'])
/** Annotations (`@onready`) get their own colour — they change lifetime, not value. */
const TYPES = new Set([
  'int', 'float', 'bool', 'String', 'Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Color',
  'Rect2', 'Transform2D', 'Transform3D', 'Array', 'Dictionary', 'Node', 'Node2D', 'Node3D',
  'Control', 'CharacterBody2D', 'RigidBody2D', 'StaticBody2D', 'Area2D', 'Camera2D', 'Label',
  'Sprite2D', 'CollisionShape2D', 'RectangleShape2D', 'PackedScene', 'Resource', 'Callable',
  'Signal', 'StringName', 'NodePath',
])

const gdscript = StreamLanguage.define<{ inString: string | null }>({
  name: 'gdscript',
  startState: () => ({ inString: null }),
  token(stream, state) {
    // A multi-line string keeps going until its own delimiter comes back.
    if (state.inString) {
      const end = state.inString
      while (!stream.eol()) {
        if (stream.match(end)) {
          state.inString = null
          return 'string'
        }
        stream.next()
      }
      return 'string'
    }

    if (stream.eatSpace()) return null

    if (stream.match('#')) {
      stream.skipToEnd()
      return 'comment'
    }

    if (stream.match('"""') || stream.match("'''")) {
      state.inString = stream.string.slice(stream.start, stream.pos)
      return 'string'
    }

    const quote = stream.peek()
    if (quote === '"' || quote === "'") {
      stream.next()
      let escaped = false
      while (!stream.eol()) {
        const ch = stream.next()
        if (escaped) {
          escaped = false
          continue
        }
        if (ch === '\\') escaped = true
        else if (ch === quote) break
      }
      return 'string'
    }

    if (stream.match(/^@[A-Za-z_]\w*/)) return 'annotation'
    if (stream.match(/^\$[\w/%]+/)) return 'nodepath'
    if (stream.match(/^\d[\d_]*(\.\d[\d_]*)?/)) return 'number'

    if (stream.match(/^[A-Za-z_]\w*/)) {
      const word = stream.string.slice(stream.start, stream.pos)
      if (KEYWORDS.has(word)) return 'keyword'
      if (CONSTANTS.has(word)) return 'atom'
      if (TYPES.has(word)) return 'type'
      // A name followed by `(` is being called, whatever else it is.
      if (stream.peek() === '(') return 'function'
      return 'variable'
    }

    stream.next()
    return null
  },
  tokenTable: {
    annotation: t.meta,
    nodepath: t.special(t.variableName),
  },
  languageData: { commentTokens: { line: '#' }, indentOnInput: /^\s*(else|elif|func|pass)$/ },
})

/**
 * Highlighting inside the achromatic constraint.
 *
 * The surround is R=G=B, so a full rainbow theme here would be the one place in
 * the studio that breaks the rule DESIGN.md opens with. Instead: three greys for
 * structure, gold for the things that are Starframe-shaped (keywords, the words
 * that make a file a program), and exactly two hues borrowed from the status
 * palette for the two token classes a person actually scans for — strings and
 * numbers. Comments recede. Nothing glows.
 */
const highlight = HighlightStyle.define([
  { tag: t.comment, color: 'var(--subtle-foreground)', fontStyle: 'italic' },
  { tag: t.keyword, color: 'var(--primary)' },
  { tag: t.atom, color: 'var(--primary)' },
  { tag: t.meta, color: 'var(--blocked)' },
  { tag: t.string, color: 'var(--pass)' },
  { tag: t.number, color: 'var(--working)' },
  { tag: t.typeName, color: 'var(--foreground)', fontWeight: '500' },
  { tag: t.function(t.variableName), color: 'var(--foreground)' },
  { tag: t.special(t.variableName), color: 'var(--working)' },
  { tag: t.propertyName, color: 'var(--foreground)' },
  { tag: t.variableName, color: 'var(--muted-foreground)' },
  { tag: t.bool, color: 'var(--primary)' },
])

/** `data` in DESIGN.md: Geist Mono 400 at 12.5px, tabular. */
const theme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '12.5px',
    backgroundColor: 'var(--background)',
    color: 'var(--foreground)',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    fontVariantNumeric: 'tabular-nums',
    lineHeight: '1.6',
  },
  '.cm-content': { padding: '12px 0', caretColor: 'var(--primary)' },
  '.cm-gutters': {
    backgroundColor: 'var(--background)',
    color: 'var(--subtle-foreground)',
    border: 'none',
    borderRight: '1px solid var(--border)',
    paddingRight: '4px',
  },
  '.cm-activeLine': { backgroundColor: 'var(--muted)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--muted)', color: 'var(--muted-foreground)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--primary)', borderLeftWidth: '2px' },
  // Selection needs an explicit rule for both the focused and blurred case, or
  // clicking away makes a selection vanish and the editor look like it lost it.
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--primary) 22%, transparent)',
  },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in srgb, var(--primary) 12%, transparent)',
  },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    backgroundColor: 'transparent',
    outline: '1px solid var(--border-strong)',
    color: 'var(--foreground)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-searchMatch': {
    backgroundColor: 'color-mix(in srgb, var(--working) 25%, transparent)',
  },
})

/** Extension by extension: `.gd` is the one that matters; the rest are courtesy. */
function languageFor(path: string): Extension {
  const ext = path.slice(path.lastIndexOf('.')).toLowerCase()
  if (ext === '.json') return json()
  if (ext === '.gd' || ext === '.gdshader' || ext === '.gdshaderinc') return gdscript
  // The TypeScript engines. `typescript: true` matters even for a .js file in
  // one of these repos — the parser is a superset, so it still reads plain
  // JavaScript correctly, whereas getting it wrong the other way turns every
  // type annotation in the file into a syntax error.
  if (ext === '.ts' || ext === '.tsx') return javascript({ typescript: true, jsx: ext === '.tsx' })
  if (ext === '.js' || ext === '.jsx' || ext === '.mjs') return javascript({ jsx: ext === '.jsx' })
  if (ext === '.html') return html()
  if (ext === '.css') return css()
  // .tscn, .tres, .godot, .cfg and friends are INI-shaped; plain text with the
  // right font beats a wrong grammar that mis-colours half the file.
  return []
}

const language = new Compartment()
const editable = new Compartment()

export interface CodeEditorProps {
  path: string
  value: string
  readOnly?: boolean
  onChange: (next: string) => void
  /** Cmd/Ctrl+S. Saving from the keyboard is the only way people save. */
  onSave?: () => void
}

export function CodeEditor({ path, value, readOnly = false, onChange, onSave }: CodeEditorProps) {
  const host = useRef<HTMLDivElement | null>(null)
  const view = useRef<EditorView | null>(null)
  // Held in a ref so changing the handler never tears down the editor and loses
  // the cursor mid-keystroke.
  const handlers = useRef({ onChange, onSave })
  handlers.current = { onChange, onSave }

  useEffect(() => {
    if (!host.current) return

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        highlightSelectionMatches(),
        history(),
        drawSelection(),
        bracketMatching(),
        // Godot's own formatter uses tabs, and a file that mixes the two is a
        // GDScript parse error, not a style disagreement.
        indentUnit.of('\t'),
        EditorState.tabSize.of(4),
        keymap.of([
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => {
              handlers.current.onSave?.()
              return true
            },
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
        ]),
        syntaxHighlighting(highlight),
        theme,
        language.of(languageFor(path)),
        editable.of(EditorView.editable.of(!readOnly)),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) handlers.current.onChange(u.state.doc.toString())
        }),
      ],
    })

    const v = new EditorView({ state, parent: host.current })
    view.current = v
    return () => {
      v.destroy()
      view.current = null
    }
    // Once. Everything that changes afterwards is reconfigured below rather than
    // rebuilt, because rebuilding drops undo history and scroll position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A new file, or the same file re-read from disk. Compared against the current
  // doc first: writing back a value we already hold would move the cursor to the
  // end on every keystroke.
  useEffect(() => {
    const v = view.current
    if (!v) return
    if (v.state.doc.toString() === value) return
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: value },
      selection: { anchor: 0 },
    })
  }, [value])

  useEffect(() => {
    view.current?.dispatch({ effects: language.reconfigure(languageFor(path)) })
  }, [path])

  useEffect(() => {
    view.current?.dispatch({
      effects: editable.reconfigure(EditorView.editable.of(!readOnly)),
    })
  }, [readOnly])

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />
}
