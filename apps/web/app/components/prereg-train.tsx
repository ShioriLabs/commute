import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { D, LETTERS, STROKES } from './prereg-train-paths'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

// One car (door + big window) spans -155..639, so the next starts a CAR width
// later. Three cars cover every slide below, which are all whole cars or, for
// a train entering an empty frame, exactly its length.
const CAR = 794
const CARS = 3

// How far the pale outline stands off each letter.
const HALO = 6

/*
 * Motion. Scene scale is ~125 units per metre (the door pair is ~2.8 m across
 * 359 units), so a km/h/s of braking is 34.7 units/s².
 *
 * The train cruises for CRUISE_S, then stops at a constant rate (4.0 km/h/s,
 * JR East's usual service rate; the 205 series is listed at 3.5) inside its
 * slide. Real time is played back faster, by at least MIN_COMPRESS and enough
 * that no run exceeds TARGET_S, a deliberate departure from real time. The
 * slide is a whole number of cars, so the first frame is the same scene as the
 * last and a replay doesn't visibly cut. After the stop the body rocks back and
 * settles (brake kickback).
 *
 * The wordmark runs at real speed and starts at the stop (see app.css).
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
// A train entering an empty frame: its front starts just off the left edge.
const ENTERING_SHIFT = CARS * CAR - 155
// translateX from which a train covers the whole frame (its front is past the right edge).
const FILLS_FRAME_X = 512 - (CARS * CAR - 155)
// translateX at which the rear of the train (x = -155 at rest) has left the frame.
const EXIT_X = 512 + 155
const LEAVE_MS = 150
// --ease-ios-spring; Web Animations can't read the custom property.
const SPRING = 'cubic-bezier(0.36, 0.66, 0.04, 1)'

// Spam taps: this many within the window and the train takes off.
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
    // Quadratic ease-out is constant deceleration; its start speed is the cruise.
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

// The Android app icon: a train pulls in and brakes, and the wordmark only
// shows once it has stopped. Tap to replay; tap while it is moving to push the
// throttle, and spam it to send the train off at 100 km/h (the 205 series'
// service top speed) before the next one pulls in.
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

  // Every run is one train arriving. The svg is reused between runs (a remount
  // of this much path data costs a visible hitch); the wordmark resets with
  // its classes.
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
    // A train entering an empty frame starts at once; the first one waits a beat.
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
      // Taps push the throttle (playback rate); it relaxes as they age out.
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

  // Accelerates from wherever the train is to top speed and out of the frame,
  // then the next train enters the empty frame.
  const launch = () => {
    const el = trainRef.current
    if (!el) return
    const x0 = currentX(el)
    const v0 = speed.current
    const dist = EXIT_X - x0
    const duration = (2 * dist) / (v0 + TOP_SPEED) * 1000
    // Constant acceleration is a quadratic; this is its cubic Bezier form.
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
      // Flushed in this frame so the next train enters with no frame of nothing.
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
      // Not while the next train is still entering: launching an almost empty
      // frame from a crawl is a long stretch of nothing.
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
          {/* Halos under all the letters, so a letter's outline never cuts into
              its neighbour; each pair shares an index and so an animation. */}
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
