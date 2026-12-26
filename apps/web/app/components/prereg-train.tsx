import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { D, LETTERS, STROKES } from './prereg-train-paths'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** A car spans -155 to 639. Three cover every slide below. */
const CAR = 794
const CARS = 3

/** The outline around each letter. */
const HALO = 6

/**
 * About 125 units per metre. The train cruises for CRUISE_S, then brakes evenly at 4.0 km/h/s,
 * played faster to fit TARGET_S. Slide by whole cars, so a replay doesn't cut.
 */
const UNITS_PER_KMH = (1000 / 3600) * 125
const BRAKE = 4.0 * UNITS_PER_KMH
const TOP_SPEED = 100 * UNITS_PER_KMH
const CRUISE_S = 0.4
const KICK_S = 0.6
const TARGET_S = 3.6
const MIN_COMPRESS = 1.5
const START_DELAY_MS = 70
const NORMAL_SHIFT = 2 * CAR
/** Starts just off the left edge. */
const ENTERING_SHIFT = CARS * CAR - 155
/** From here on the train fills the frame. */
const FILLS_FRAME_X = 512 - (CARS * CAR - 155)
/** From here on the train is out of the frame. */
const EXIT_X = 512 + 155
const LEAVE_MS = 150
/** --ease-ios-spring; Web Animations can't read the property. */
const SPRING = 'cubic-bezier(0.36, 0.66, 0.04, 1)'

/** This many taps in the window launch the train. */
const SPAM_WINDOW_MS = 1200
const LAUNCH_TAPS = 4
const BLUR_AT_TOP = 30

function arrivalRun(shift: number) {
  const ac2 = BRAKE * CRUISE_S
  const v = -ac2 + Math.sqrt(ac2 * ac2 + 2 * BRAKE * shift)
  const brakeS = v / BRAKE
  const total = CRUISE_S + brakeS + KICK_S
  const compress = Math.max(MIN_COMPRESS, total / TARGET_S)
  const at = (s: number) => s / total
  const keyframes: Keyframe[] = [
    { transform: `translateX(${-shift}px)`, offset: 0, easing: 'linear' },
    // A quadratic ease-out is even braking.
    { transform: `translateX(${-(v * brakeS) / 2}px)`, offset: at(CRUISE_S), easing: 'cubic-bezier(.33, .67, .55, 1)' },
    { transform: 'translateX(0)', offset: at(CRUISE_S + brakeS), easing: SPRING },
    { transform: 'translateX(-6px)', offset: at(CRUISE_S + brakeS + 0.2), easing: SPRING },
    { transform: 'translateX(2px)', offset: at(CRUISE_S + brakeS + 0.4), easing: SPRING },
    { transform: 'translateX(0)', offset: 1 }
  ]
  return { keyframes, duration: (total / compress) * 1000, stopAt: (at(CRUISE_S + brakeS) * total / compress) * 1000 }
}

const currentX = (el: Element) => new DOMMatrix(getComputedStyle(el).transform).m41
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Car({ dx }: { dx: number }) {
  return (
    <g transform={`translate(${dx})`}>
      <use href="#pt-stroke0" fill="#E4FAFB" />
      <path d={STROKES.window} strokeWidth="16" stroke="#60677E" mask="url(#pt-m0)" />
      <use href="#pt-stroke2" fill="#FFF8F8" />
      <path d={STROKES.door} strokeWidth="16" stroke="#60677E" mask="url(#pt-m2)" />
      <use href="#pt-stroke4" fill="#FFF8F8" />
      <rect x="-155" y="341" width={CAR} height="52" fill="#F55875" fillOpacity="0.8" />
      <use href="#pt-stroke5" fill="#60677E" />
      <path d={STROKES.shadow} fill="#AAA7A7" mask="url(#pt-m4)" />
      <path d={STROKES.seam} strokeWidth="8" stroke="#8088A5" />
      <path d={STROKES.seam} strokeWidth="4" stroke="#686E82" />
      <use href="#pt-stroke7" fill="#E4FAFB" />
      <path d={STROKES.win2} strokeWidth="16" stroke="#60677E" mask="url(#pt-m7)" />
      <use href="#pt-stroke9" fill="#E4FAFB" />
      <path d={STROKES.win3} strokeWidth="16" stroke="#60677E" mask="url(#pt-m9)" />
    </g>
  )
}

type Phase = 'moving' | 'rest' | 'leaving' | 'launching'

/**
 * The Android icon: a train stops, then the wordmark shows. Tap to replay, tap while moving to
 * speed up, spam to launch it.
 */
export default function PreregTrain({ className }: { className?: string }) {
  const [run, setRun] = useState(0)
  const [entering, setEntering] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const trainRef = useRef<SVGGElement>(null)
  const blurRef = useRef<SVGFEGaussianBlurElement>(null)
  const anim = useRef<Animation | null>(null)
  const phase = useRef<Phase>('rest')
  const taps = useRef<number[]>([])
  const speed = useRef(0)
  const timers = useRef<number[]>([])
  const launchRaf = useRef(0)

  useEffect(() => () => {
    timers.current.forEach(window.clearTimeout)
    cancelAnimationFrame(launchRaf.current)
  }, [])

  // One arrival per run. Reuse the svg; remounting it stutters.
  useIsoLayoutEffect(() => {
    const el = trainRef.current
    if (!el || prefersReducedMotion()) {
      phase.current = 'rest'
      setStopped(true)
      return
    }
    anim.current?.cancel()
    el.removeAttribute('filter')
    blurRef.current?.setAttribute('stdDeviation', '0 0')
    const shift = entering ? ENTERING_SHIFT : NORMAL_SHIFT
    const { keyframes, duration, stopAt } = arrivalRun(shift)
    // Only the first train waits.
    const delay = entering ? 0 : START_DELAY_MS
    const a = el.animate(keyframes, { duration, delay, fill: 'both' })
    anim.current = a
    phase.current = 'moving'
    let rate = 1
    let prevX = -shift
    let prevT = performance.now()
    let raf = 0
    const tick = () => {
      if (phase.current !== 'moving') return
      const now = performance.now()
      /** Taps raise the speed for a while. */
      const recent = taps.current.filter(t => now - t < SPAM_WINDOW_MS).length
      const target = 1 + 0.4 * Math.min(recent, LAUNCH_TAPS - 1)
      rate += (target - rate) * 0.2
      a.updatePlaybackRate(rate)
      const x = currentX(el)
      if (now > prevT) speed.current = Math.max(0, ((x - prevX) / (now - prevT)) * 1000)
      prevX = x
      prevT = now
      if ((a.currentTime as number) >= delay + stopAt) {
        phase.current = 'rest'
        speed.current = 0
        setStopped(true)
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      a.cancel()
    }
  }, [run, entering])

  const replay = () => {
    phase.current = 'leaving'
    setLeaving(true)
    timers.current.push(window.setTimeout(() => {
      setEntering(false)
      setLeaving(false)
      setStopped(false)
      setRun(r => r + 1)
    }, LEAVE_MS))
  }

  /** Speed up and leave, then the next train enters. */
  const launch = () => {
    const el = trainRef.current
    if (!el) return
    const x0 = currentX(el)
    const v0 = speed.current
    const dist = EXIT_X - x0
    const duration = (2 * dist) / (v0 + TOP_SPEED) * 1000
    // Even acceleration, as a cubic Bezier.
    const c1 = (2 * v0) / (v0 + TOP_SPEED)
    const out = el.animate(
      [{ transform: `translateX(${x0}px)` }, { transform: `translateX(${EXIT_X}px)` }],
      { duration, easing: `cubic-bezier(0.3333, ${c1 / 3}, 0.6667, ${(c1 + 1) / 3})`, fill: 'both' }
    )
    anim.current?.cancel()
    anim.current = out
    phase.current = 'launching'
    setLeaving(true)
    el.setAttribute('filter', 'url(#pt-blur)')
    const tick = () => {
      const t = Math.min(1, (out.currentTime as number) / duration)
      const v = v0 + (TOP_SPEED - v0) * t
      blurRef.current?.setAttribute('stdDeviation', `${(v / TOP_SPEED) * BLUR_AT_TOP} 0`)
      if (t < 1) {
        launchRaf.current = requestAnimationFrame(tick)
        return
      }
      // Flush, or an empty frame shows.
      flushSync(() => {
        setEntering(true)
        setLeaving(false)
        setStopped(false)
        setRun(r => r + 1)
      })
    }
    launchRaf.current = requestAnimationFrame(tick)
  }

  const handleTap = () => {
    if (prefersReducedMotion()) return
    const now = performance.now()
    taps.current = [...taps.current.filter(t => now - t < SPAM_WINDOW_MS), now]
    const spamming = taps.current.length >= LAUNCH_TAPS
    if (phase.current === 'moving') {
      // Not while the next train is still entering.
      const el = trainRef.current
      if (spamming && el && currentX(el) >= FILLS_FRAME_X) launch()
    } else if (phase.current === 'rest') {
      if (spamming) launch()
      else replay()
    }
  }

  return (
    <button type="button" aria-label="Putar ulang animasi" onClick={handleTap} className={`block cursor-pointer overflow-hidden ${className ?? ''}`}>
      <svg
        viewBox="0 0 512 512"
        fill="none"
        role="img"
        aria-label="Commute"
        className={`pt-svg w-full h-full ${stopped ? 'pt-stopped' : ''} ${stopped && leaving ? 'pt-leaving' : ''}`}
      >
        <defs>
          <clipPath id="pt-clip"><rect width="512" height="512" /></clipPath>
          <filter id="pt-blur" x="-10%" y="0" width="120%" height="100%">
            <feGaussianBlur ref={blurRef} stdDeviation="0 0" />
          </filter>
          {Object.entries(D).map(([k, d]) => <path key={k} id={`pt-${k}`} d={d} />)}
          {[['m0', 'stroke0'], ['m2', 'stroke2'], ['m7', 'stroke7'], ['m9', 'stroke9']].map(([m, k]) => (
            <mask key={m} id={`pt-${m}`} fill="white"><use href={`#pt-${k}`} /></mask>
          ))}
          <mask id="pt-m4" maskUnits="userSpaceOnUse" x="-132" y="39" width="375" height="517" fill="black">
            <rect fill="white" x="-132" y="39" width="375" height="517" />
            <use href="#pt-stroke4" />
            <use href="#pt-stroke5" />
          </mask>
        </defs>
        <g clipPath="url(#pt-clip)">
          <rect width="512" height="512" fill="#FFECEC" />
          <g ref={trainRef}>
            {Array.from({ length: CARS }, (_, i) => <Car key={i} dx={i * CAR} />)}
          </g>
          {/* Outlines under every letter. Each pair shares an index, and so its animation. */}
          {LETTERS.map((d, i) => (
            <g key={`h${i}`} className="pt-letter" style={{ '--i': i } as React.CSSProperties}>
              <path d={d} stroke="#FFE5EA" strokeWidth={HALO * 2 + 4} strokeLinejoin="round" fill="#FFE5EA" />
              <path d={d} stroke="#FFECEC" strokeWidth={HALO * 2} strokeLinejoin="round" fill="#FFECEC" />
            </g>
          ))}
          {LETTERS.map((d, i) => (
            <path key={`l${i}`} className="pt-letter" style={{ '--i': i } as React.CSSProperties} d={d} fill="#F55875" />
          ))}
        </g>
      </svg>
    </button>
  )
}
