import { cn } from '@/lib/utils'

/*
  THE MARK — a gold star inside a frame.

  Both halves of the name are in it: the star is the thing you are making, the
  four corner brackets are the frame you make it in. The brackets take
  currentColor so the mark inherits whichever register it lands in; the star is
  always gold, because gold means Starframe itself and nothing else.
*/

const STAR =
  'M12 4.5 L13.82 9.49 L19.13 9.68 L14.95 12.96 L16.41 18.07 ' +
  'L12 15.1 L7.59 18.07 L9.05 12.96 L4.87 9.68 L10.18 9.49 Z'

export function StarMark({
  size = 22,
  frame = true,
  className,
}: {
  size?: number
  /** The corner brackets. Drop them below ~18px, where they turn to mud. */
  frame?: boolean
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      aria-hidden
      fill="none"
    >
      {frame && (
        <g
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="butt"
          strokeLinejoin="miter"
          opacity={0.55}
        >
          <path d="M2 7 V2 H7" />
          <path d="M17 2 H22 V7" />
          <path d="M22 17 V22 H17" />
          <path d="M7 22 H2 V17" />
        </g>
      )}
      <path d={STAR} fill="var(--gold)" />
    </svg>
  )
}

export function Wordmark({
  size = 22,
  className,
}: {
  size?: number
  className?: string
}) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <StarMark size={size + 4} />
      <span
        className="font-display font-semibold leading-none"
        style={{ fontSize: size, letterSpacing: '-0.02em' }}
      >
        Starframe
      </span>
    </span>
  )
}
