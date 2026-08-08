import { cn } from '@/lib/utils'

/*
  CARTRIDGE — the stroke-only monochrome variant of the illustration language.

  This is the entire retro footprint inside the Workbench. The full plates
  (flat fills, fixed light at 315°, halftone, one off-register colour plate)
  belong to the Overworld; in the studio the same drawings appear undressed:

    16×16 on a 2px grid · 1.5px stroke · currentColor · no fill
    butt caps, miter joins · chamfers on machines, radii on creatures

  Hats and kinds are user-definable data, so every kind carries a glyph string
  as its own fallback. When a key has no plate we render that glyph rather than
  a generic placeholder — a project that invents "Bestiary" still gets its ☗.
*/

type CartridgeProps = {
  /** Hat or kind key, e.g. `story`, `art-director`, `character`. */
  name: string
  /** Unicode glyph from the kind/hat record, drawn when no plate exists. */
  glyph?: string
  className?: string
  /** Rendered size in px. Stays on the 2px grid at 16, 24, 32. */
  size?: number
}

const P = (d: string) => d

/** Every plate is a list of `d` strings on the same 16×16 grid. */
const PLATES: Record<string, string[]> = {
  // ── Hats ────────────────────────────────────────────────────────────────
  // A nib. Chamfered, because a pen is a machine.
  story: [P('M12 2 L14 4 L6 12 L3 13 L4 10 Z'), P('M4 10 L6 12')],
  // Ground plane in 2:1 dimetric — the same projection the plates are drawn in.
  'level-designer': [
    P('M8 3 L14 8 L8 13 L2 8 Z'),
    P('M5 5.5 L11 10.5'),
    P('M11 5.5 L5 10.5'),
  ],
  // A cog reduced to its chamfered housing.
  mechanics: [
    P('M6 2 H10 L14 6 V10 L10 14 H6 L2 10 V6 Z'),
    P('M8 5.5 L10.5 8 L8 10.5 L5.5 8 Z'),
  ],
  // A framed picture — the art mat itself, at 16px.
  'art-director': [
    P('M2 3 H14 V13 H2 Z'),
    P('M3 11 L6.5 7.5 L9 10 L11 8 L13 10'),
    P('M11 5.5 L12 5.5'),
  ],
  // Board columns.
  producer: [P('M2 3 H14 V13 H2 Z'), P('M6 3 V13'), P('M10 3 V13')],
  // A pennant. Marketing plants a flag.
  marketing: [P('M4 2 V14'), P('M4 3 H13 L11 6 L13 9 H4')],
  // A prompt.
  technical: [
    P('M2 3 H14 V13 H2 Z'),
    P('M5 7 L7.5 9.5 L5 12'),
    P('M9 12 H12'),
  ],

  // ── Kinds ───────────────────────────────────────────────────────────────
  note: [P('M4 2 H10 L13 5 V14 H4 Z'), P('M10 2 V5 H13')],
  'style-guide': [P('M5 2 H14 V11 H5 Z'), P('M2 5 H11 V14 H2 Z')],
  doc: [
    P('M3 2 H13 V14 H3 Z'),
    P('M5.5 5.5 H10.5'),
    P('M5.5 8 H10.5'),
    P('M5.5 10.5 H9'),
  ],
  // A creature, so the head is a radius and not a chamfer.
  character: [
    P('M10.5 5 A2.5 2.5 0 1 1 5.5 5 A2.5 2.5 0 1 1 10.5 5'),
    P('M3 14 V12 L5.5 9.5 H10.5 L13 12 V14'),
  ],
  faction: [P('M8 2 L14 4 V8 L8 14 L2 8 V4 Z'), P('M8 6 V10')],
  place: [P('M2 8 L8 2 L14 8'), P('M4 8 V14 H12 V8')],
  quest: [P('M8 2 L14 8 L8 14 L2 8 Z'), P('M8 6 L10 8 L8 10 L6 8 Z')],
  // A dimetric crate — the same 26.565° the plates use.
  item: [
    P('M8 2 L14 5.5 V10.5 L8 14 L2 10.5 V5.5 Z'),
    P('M2 5.5 L8 9 L14 5.5'),
    P('M8 9 V14'),
  ],
  level: [
    P('M8 3 L14 8 L8 13 L2 8 Z'),
    P('M5 5.5 L11 10.5'),
    P('M11 5.5 L5 10.5'),
  ],
  map: [
    P('M2 4 L6 2 L10 4 L14 2 V12 L10 14 L6 12 L2 14 Z'),
    P('M6 2 V12'),
    P('M10 4 V14'),
  ],
  weapon: [P('M9 2 L4 9 H7.5 L7 14 L12 7 H8.5 Z')],

  // ── Structure ───────────────────────────────────────────────────────────
  node: [
    P('M11 8 A3 3 0 1 1 5 8 A3 3 0 1 1 11 8'),
    P('M8 2 V5'),
    P('M8 11 V14'),
    P('M2 8 H5'),
    P('M11 8 H14'),
  ],
  edge: [
    P('M6 12 A2 2 0 1 1 2 12 A2 2 0 1 1 6 12'),
    P('M14 4 A2 2 0 1 1 10 4 A2 2 0 1 1 14 4'),
    P('M5.4 10.6 L10.6 5.4'),
  ],
  card: [P('M2 3 H14 V13 H2 Z'), P('M2 6 H14')],
  // The live tile: a chamfered plate with a play triangle cut into it. Every
  // edge is a 45° cut, which is what keeps it in the same set as the hats.
  tile: [
    P('M4 2 H12 L14 4 V12 L12 14 H4 L2 12 V4 Z'),
    P('M6.5 5 L10 8.5 L6.5 12 Z'),
  ],
  // A gate: two posts, a lintel, and the bar that is either down or it is not.
  // A boolean drawn as a machine, so it gets chamfers.
  gate: [
    P('M2 3 H14'),
    P('M4 3 V14'),
    P('M12 3 V14'),
    P('M4 8 H12'),
  ],
  'contact-sheet': [
    P('M2 3 H7 V7.5 H2 Z'),
    P('M9 3 H14 V7.5 H9 Z'),
    P('M2 9.5 H7 V14 H2 Z'),
    P('M9 9.5 H14 V14 H9 Z'),
  ],
}

export function Cartridge({ name, glyph, className, size = 16 }: CartridgeProps) {
  const plate = PLATES[name]

  if (!plate) {
    return (
      <span
        aria-hidden
        className={cn('inline-flex items-center justify-center leading-none', className)}
        style={{ width: size, height: size, fontSize: size * 0.8 }}
      >
        {glyph ?? '·'}
      </span>
    )
  }

  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="butt"
      strokeLinejoin="miter"
    >
      {plate.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  )
}

export function hasCartridge(name: string) {
  return name in PLATES
}
