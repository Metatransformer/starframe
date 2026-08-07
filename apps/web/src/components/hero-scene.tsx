import { cn } from '@/lib/utils'

/*
  THE FRONT DOOR.

  The studio is deliberately quiet — it is a frame around the user's art and it
  has no business competing with it. The project picker is the one screen with
  no user art on it at all, so it is the one place the illustration voice gets
  to breathe.

  This is the soft register of the language rather than the constructed one:
  billowing canopies, rounded silhouettes, a warm horizon under a cool sky.
  Creatures get radii — here everything is a creature. The only straight-edged,
  saturated thing in the frame is the gold star, which is the mark.

  The viewBox matches the band's own proportions (1440×300) so nothing important
  is cropped at desktop width, and the scene is laid out with the tree and the
  figure on the RIGHT, clear of the wordmark that sits over the left third.

  All shapes, no strokes: crisp at any width, ~5KB, no requests.
*/

function Cloud({
  x,
  y,
  scale = 1,
  fill,
  opacity = 1,
}: {
  x: number
  y: number
  scale?: number
  fill: string
  opacity?: number
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} fill={fill} opacity={opacity}>
      <circle cx={22} cy={30} r={22} />
      <circle cx={54} cy={20} r={30} />
      <circle cx={92} cy={30} r={22} />
      <circle cx={120} cy={38} r={15} />
      <rect x={18} y={36} width={106} height={18} rx={9} />
    </g>
  )
}

/** A four-point twinkle — light, not a second logo. */
function Sparkle({ x, y, r = 5, opacity = 1 }: { x: number; y: number; r?: number; opacity?: number }) {
  const k = r * 0.18
  return (
    <path
      d={`M${x} ${y - r} Q${x + k} ${y - k} ${x + r} ${y} Q${x + k} ${y + k} ${x} ${y + r}
          Q${x - k} ${y + k} ${x - r} ${y} Q${x - k} ${y - k} ${x} ${y - r} Z`}
      fill="var(--gold)"
      opacity={opacity}
    />
  )
}

function Tree({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      {/* Trunk: a lazy S, never a straight line. */}
      <path
        d="M-4 0 C-5 -20 -9 -30 -6 -44 C-4 -52 2 -54 4 -62 L10 -60 C7 -50 2 -46 2 -38 C2 -26 5 -14 5 0 Z"
        fill="#090D14"
      />
      {/* A branch reaching left, because a symmetrical tree looks stamped. */}
      <path d="M-6 -44 C-14 -50 -22 -52 -30 -58 L-27 -62 C-19 -57 -12 -55 -5 -50 Z" fill="#090D14" />
      {/* Canopy — billowing, built from overlapping rounds. */}
      <g fill="#0E1622">
        <circle cx={-34} cy={-68} r={18} />
        <circle cx={-8} cy={-84} r={27} />
        <circle cx={22} cy={-74} r={21} />
        <circle cx={2} cy={-60} r={21} />
        <circle cx={-24} cy={-53} r={15} />
        <circle cx={32} cy={-57} r={14} />
      </g>
      {/* Rim light off the horizon, low and warm. */}
      <g fill="#2E3242" opacity={0.9}>
        <circle cx={30} cy={-79} r={9} />
        <circle cx={13} cy={-93} r={7} />
      </g>
    </g>
  )
}

export function HeroScene({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1440 300"
      className={cn('block h-full w-full', className)}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
    >
      <defs>
        <linearGradient id="sf-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0C1017" />
          <stop offset="44%" stopColor="#1A2231" />
          <stop offset="72%" stopColor="#3B3A40" />
          <stop offset="88%" stopColor="#7C5C3C" />
          <stop offset="100%" stopColor="#C08D48" />
        </linearGradient>
        <radialGradient id="sf-moonglow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#F2E9D4" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#F2E9D4" stopOpacity="0" />
        </radialGradient>
        {/* The scene meets the page instead of stopping at a hard seam. The
            fade sits BELOW everything worth looking at — see the ground line. */}
        <linearGradient id="sf-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0A0A0A" stopOpacity="0" />
          <stop offset="100%" stopColor="#0A0A0A" stopOpacity="1" />
        </linearGradient>
        {/* Only the left third carries type, so only the left third is dimmed. */}
        <linearGradient id="sf-scrim" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#0A0A0A" stopOpacity="0.72" />
          <stop offset="55%" stopColor="#0A0A0A" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#0A0A0A" stopOpacity="0" />
        </linearGradient>
      </defs>

      <rect width="1440" height="300" fill="url(#sf-sky)" />

      <circle cx="1188" cy="74" r="104" fill="url(#sf-moonglow)" />
      <circle cx="1188" cy="74" r="34" fill="#F2E9D4" opacity="0.94" />

      <Sparkle x={214} y={44} r={7} opacity={0.9} />
      <Sparkle x={470} y={26} r={4} opacity={0.55} />
      <Sparkle x={880} y={54} r={5} opacity={0.75} />
      <Sparkle x={1330} y={132} r={4} opacity={0.5} />
      <Sparkle x={640} y={96} r={3} opacity={0.45} />

      <Cloud x={60} y={58} scale={1.2} fill="#232C3D" opacity={0.9} />
      <Cloud x={860} y={30} scale={0.85} fill="#202838" opacity={0.7} />
      <Cloud x={430} y={104} scale={1.6} fill="#3A3A44" opacity={0.5} />
      <Cloud x={1120} y={148} scale={1.05} fill="#4A4048" opacity={0.45} />

      {/* Far ridge. */}
      <path
        d="M0 208 C160 168 268 194 388 184 C520 172 596 138 748 152 C900 166 992 194 1136 182
           C1268 172 1360 192 1440 182 L1440 300 L0 300 Z"
        fill="#1B2331"
      />
      {/* Middle ridge. */}
      <path
        d="M0 232 C144 208 254 228 382 220 C530 210 646 182 810 198 C962 212 1072 236 1222 226
           C1324 220 1394 230 1440 224 L1440 300 L0 300 Z"
        fill="#131926"
      />
      {/* Near hill — the one the tree stands on. */}
      <path
        d="M0 264 C180 242 314 258 462 250 C634 240 754 218 934 234 C1104 249 1258 262 1440 248
           L1440 300 L0 300 Z"
        fill="#0B0F16"
      />

      <Tree x={1000} y={251} scale={1.05} />

      {/* Someone small, sitting, looking at the sky. This is the whole promise
          of the product in one shape: a person and a world they made. */}
      <g fill="#090D14" transform="translate(1064 249)">
        <path d="M0 0 C-1 -10 2 -17 9 -18 C16 -19 20 -13 20 -4 L20 0 Z" />
        <circle cx={10} cy={-22} r={6.5} />
        <path d="M18 -2 C25 -2 30 -1 33 1 L33 2 L18 2 Z" />
      </g>

      {/* Grass, only where the eye lands. */}
      <g stroke="#090D14" strokeWidth={2.5} strokeLinecap="round" fill="none">
        <path d="M1112 254 C1114 246 1118 242 1122 240" />
        <path d="M1126 256 C1128 250 1131 246 1136 244" />
        <path d="M940 250 C942 242 946 238 950 236" />
        <path d="M262 262 C264 254 268 250 272 248" />
      </g>

      <rect y="272" width="1440" height="28" fill="url(#sf-fade)" />
      <rect width="1440" height="300" fill="url(#sf-scrim)" />
    </svg>
  )
}
