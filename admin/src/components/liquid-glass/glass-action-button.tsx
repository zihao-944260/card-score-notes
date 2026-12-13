// LeiBox liquid-glass-action-button · Bilal Abdullah Gürşen, MIT (see LICENSE).
// Controlled form version: Vue owns validation, the request and navigation.
import type { CSSProperties } from 'react'
import { GlassLayer } from './glass-layer'

export type GlassActionState = 'idle' | 'pending' | 'success'

const svg = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const
// Optically centred: the head carries the weight, so the arrow sits one unit left of the
// box centre and reads as centred in the droplet.
const Arrow = () => (
  <svg {...svg} strokeWidth="2">
    <path d="M4 12h14" />
    <path d="m11 5 7 7-7 7" />
  </svg>
)
const Spinner = () => (
  <svg {...svg} strokeWidth="2.5" data-glass-spin="">
    <path d="M21 12a9 9 0 1 1-6.22-8.56" />
  </svg>
)
const Check = () => (
  <svg {...svg} strokeWidth="2.5">
    <path data-glass-draw="" d="M4.5 12.75l6 6 9-13.5" />
  </svg>
)

export function GlassActionButton({ state }: { state: GlassActionState }) {
  const idle = state === 'idle'
  const label = idle ? '登录' : state === 'pending' ? '登录中' : '登录成功'
  return (
    <button
      type="submit"
      className="login-action"
      data-glass-host=""
      data-glass-tempo="quick"
      data-state={state}
      aria-label="登录"
      aria-busy={state === 'pending'}
      aria-disabled={!idle}
    >
      <GlassLayer
        material="tinted"
        droplet={idle ? 'apart' : 'merged'}
        pulse={state === 'success' ? 1 : 0}
        pulseHold={1.14}
      />
      <span className="login-action__label" role="status">
        <span key={state}>
          {Array.from(label, (char, i) => (
            <span
              key={i}
              data-glass-letter={idle ? undefined : ''}
              style={{ '--glass-c': i } as CSSProperties}
            >
              {char}
            </span>
          ))}
        </span>
      </span>
      {idle && <span aria-hidden data-glass-fallback="" />}
      <span aria-hidden data-glass-drop="">
        <span key={state} data-glass-in={idle ? undefined : ''}>
          {idle ? <Arrow /> : state === 'pending' ? <Spinner /> : <Check />}
        </span>
      </span>
    </button>
  )
}
