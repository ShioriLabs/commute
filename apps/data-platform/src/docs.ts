import './style.css'
import { createDotField } from './docs-field'

// Filter, deep links and dot fields. The page must work without this.

const filter = document.querySelector<HTMLInputElement>('#filter')
const empty = document.querySelector<HTMLElement>('#filter-empty')
const endpoints = [...document.querySelectorAll<HTMLDetailsElement>('[data-endpoint]')]
const sections = [...document.querySelectorAll<HTMLElement>('section[id]')]

function applyFilter(raw: string): void {
  const query = raw.trim().toLowerCase()
  let matches = 0

  for (const endpoint of endpoints) {
    // Method, path and summary, lowercased at build time.
    const hit = query === '' || (endpoint.dataset.search ?? '').includes(query)
    endpoint.hidden = !hit
    if (hit) matches++
    // Open matches while filtering.
    if (query !== '') endpoint.open = hit
    else endpoint.open = false
  }

  // Hide sections without matches.
  for (const section of sections) {
    const visible = [...section.querySelectorAll<HTMLDetailsElement>('[data-endpoint]')]
      .some(endpoint => !endpoint.hidden)
    section.hidden = !visible
  }

  // Use the attribute; a `hidden` class would win over it.
  if (empty) empty.hidden = matches > 0
}

filter?.addEventListener('input', () => applyFilter(filter.value))

// `/` focuses the filter, unless the user is typing.
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.metaKey || event.ctrlKey) return
  const active = document.activeElement
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return
  event.preventDefault()
  filter?.focus()
})

/** Open the endpoint a link points at. */
function openFromHash(): void {
  const id = location.hash.slice(1)
  if (!id) return
  const target = document.getElementById(id)
  if (target instanceof HTMLDetailsElement) target.open = true
}

openFromHash()
window.addEventListener('hashchange', openFromHash)

// copy buttons

/** One listener for every copy button. They ship `hidden`. */
const copyButtons = document.querySelectorAll<HTMLButtonElement>('button.copy')
for (const button of copyButtons) button.hidden = false

if (copyButtons.length) {
  document.addEventListener('click', (event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button.copy')
    if (!button) return

    // Use `data-copy`, else the code block's text.
    const text = button.dataset.copy
      ?? button.parentElement?.querySelector('pre')?.textContent
      ?? ''
    // Without https, the clipboard API is missing.
    const write = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'))

    void write.catch(() => {
      const scratch = document.createElement('textarea')
      scratch.value = text
      scratch.setAttribute('readonly', '')
      scratch.style.position = 'fixed'
      scratch.style.opacity = '0'
      document.body.append(scratch)
      scratch.select()
      document.execCommand('copy')
      scratch.remove()
    }).finally(() => {
      const original = button.textContent
      button.textContent = 'Tersalin'
      button.classList.add('text-accent')
      setTimeout(() => {
        button.textContent = original
        button.classList.remove('text-accent')
      }, 1200)
    })
  })
}

// sidebar scroll-spy

/** Mark the last section whose top passed the reading line. The observer only says when to check. */
const groups = [...document.querySelectorAll<HTMLElement>('.nav-group')]
  .map(group => ({ group, section: document.getElementById(group.dataset.spy ?? '') }))
  .filter((g): g is { group: HTMLElement, section: HTMLElement } => g.section !== null)

/** The mobile chips, by section id. */
const chips = new Map(
  [...document.querySelectorAll<HTMLAnchorElement>('[data-spy-chip]')]
    .map(chip => [chip.dataset.spyChip ?? '', chip])
)

if (groups.length) {
  let queued = false
  let lastActive = ''

  const sync = (): void => {
    queued = false
    // A fifth down the viewport.
    const line = window.innerHeight * 0.2
    let active = -1
    for (let i = 0; i < groups.length; i++) {
      if (groups[i]!.section.getBoundingClientRect().top <= line) active = i
    }
    for (let i = 0; i < groups.length; i++) {
      groups[i]!.group.classList.toggle('is-active', i === active)
    }

    const activeId = active >= 0 ? groups[active]!.section.id : ''
    if (activeId === lastActive) return
    lastActive = activeId
    for (const [id, chip] of chips) {
      const on = id === activeId
      chip.classList.toggle('is-active', on)
      // Scroll the chip into view, only when it changes.
      if (on) chip.scrollIntoView({ block: 'nearest', inline: 'center' })
    }
  }

  const schedule = (): void => {
    if (queued) return
    queued = true
    requestAnimationFrame(sync)
  }

  // Wake only when a section edge crosses the viewport.
  const spy = new IntersectionObserver(schedule)
  for (const { section } of groups) spy.observe(section)
  window.addEventListener('scroll', schedule, { passive: true })
  sync()
}

// the dot fields

// Decoration only; never delay the text.

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

const mastheadCanvas = document.querySelector<HTMLCanvasElement>('#docs-field')
const wordmarkCanvas = document.querySelector<HTMLCanvasElement>('#docs-wordmark')

if (mastheadCanvas) {
  const field = createDotField(mastheadCanvas, 'masthead')
  /** Wait until idle. Safari has no requestIdleCallback. */
  const boot = (): void => field?.paintStatic()
  if ('requestIdleCallback' in window) requestIdleCallback(boot, { timeout: 500 })
  else setTimeout(boot, 1)
}

if (wordmarkCanvas) {
  const field = createDotField(wordmarkCanvas, 'wordmark')

  if (field && reduceMotion) {
    // Reduced motion still shows the wordmark, without the reveal.
    field.paintStatic()
  } else if (field) {
    /** Run only while the footer is on screen. */
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) field.start()
        else field.stop()
      }
    }, { rootMargin: '100px' })
    observer.observe(wordmarkCanvas)
  }
}
