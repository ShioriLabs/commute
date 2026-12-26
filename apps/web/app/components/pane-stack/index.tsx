import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useIsDesktop } from '~/hooks/is-desktop'
import { DeckSlotContext, PaneStackContext, type DeckSlot, type PaneStackApi } from './context'
import PaneCard from './pane-content'
import { canPush, MAX_PANE_STACK_DEPTH, paneKey, paneUrl, type PaneDescriptor } from './model'

/** Marks a history entry as ours. Module scope, so ids survive remounts. */
let paneEntrySeq = 0

interface PaneEntry {
  /** Also in the entry's history state. */
  id: number
  pane: PaneDescriptor
  key: string
  /** Leaving: mounted, but no longer counted in the depth. */
  exiting: boolean
  /** The card's animated close. */
  close: (() => void) | null
  /** Focus this once the card is gone. */
  returnFocus: HTMLElement | null
}

interface PaneStackProviderProps {
  /** What is selected on the map, like `station:KCI/MRI`. Any change closes the deck. */
  baseKey: string | null
  /** The cards still open, whenever they change. The map uses it to undo what a card drew. */
  onEntriesChange?: (panes: readonly PaneDescriptor[]) => void
  children: ReactNode
}

/** The cards pushed over the map's detail card. The map owns the base one. */
export default function PaneStackProvider({ baseKey, onEntriesChange, children }: PaneStackProviderProps) {
  const isDesktop = useIsDesktop()
  const [entries, setEntries] = useState<PaneEntry[]>([])

  // Right during a handler, or two quick clicks push twice.
  const entriesRef = useRef<PaneEntry[]>(entries)
  const commit = useCallback((next: PaneEntry[]) => {
    entriesRef.current = next
    setEntries(next)
  }, [])

  /** The base card's animated close, so all leave together. */
  const baseCloseRef = useRef<(() => void) | null>(null)
  const registerBaseClose = useCallback((close: (() => void) | null) => {
    baseCloseRef.current = close
  }, [])

  // The entry to pop once its exit has landed.
  const pendingBackRef = useRef<number | null>(null)
  // A popstate of our own; ignore it.
  const selfPopRef = useRef(false)

  const isDesktopRef = useRef(isDesktop)
  useEffect(() => {
    isDesktopRef.current = isDesktop
  })

  /** Pop the entry, if it is still ours. */
  const runPendingBack = useCallback(() => {
    const id = pendingBackRef.current
    if (id === null) return
    pendingBackRef.current = null

    // A navigation inside the card replaces our entry.
    if (window.history.state?.paneEntryId !== id) return

    selfPopRef.current = true
    window.history.back()
  }, [])

  const push = useCallback((pane: PaneDescriptor, trigger: HTMLElement | null) => {
    if (!isDesktopRef.current) return false
    if (!canPush(entriesRef.current, pane)) return false

    const id = ++paneEntrySeq
    window.history.pushState(
      {
        ...window.history.state,
        // react-router needs `idx`, or its next one is NaN.
        idx: (window.history.state?.idx ?? 0) + 1,
        paneEntryId: id
      },
      '',
      paneUrl(pane)
    )

    commit([...entriesRef.current, {
      id,
      pane,
      key: paneKey(pane),
      exiting: false,
      close: null,
      returnFocus: trigger
    }])
    return true
  }, [commit])

  /** Start the exit from `from` up, and owe one step back. False when nothing was open. */
  const beginExit = useCallback((from: number) => {
    const live = entriesRef.current.filter(entry => !entry.exiting)
    if (live.length === 0) return false

    const doomed = entriesRef.current.slice(from)
    commit(entriesRef.current.map((entry, i) => (i >= from ? { ...entry, exiting: true } : entry)))
    // After the commit, so the card below moves in the same frame.
    doomed.forEach(entry => entry.close?.())

    // One step back always reaches the map. See MAX_PANE_STACK_DEPTH.
    pendingBackRef.current = doomed[0]?.id ?? null
    return true
  }, [commit])

  const pop = useCallback(() => {
    beginExit(entriesRef.current.length - 1)
  }, [beginExit])

  const closeAll = useCallback(() => {
    // All leave together.
    beginExit(0)
    baseCloseRef.current?.()
  }, [beginExit])

  /**
   * Drop the card, restore focus, then touch history. Going back earlier lets react-router break
   * the exit. Must be stable.
   */
  const registerCardClose = useCallback((id: number, close: (() => void) | null) => {
    const target = entriesRef.current.find(candidate => candidate.id === id)
    if (target) target.close = close
  }, [])

  const handleCardClosed = useCallback((id: number) => {
    const entry = entriesRef.current.find(candidate => candidate.id === id)
    commit(entriesRef.current.filter(candidate => candidate.id !== id))

    const target = entry?.returnFocus
    if (target?.isConnected) target.focus()

    if (entriesRef.current.every(candidate => !candidate.exiting)) runPendingBack()
  }, [commit, runPendingBack])

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      // Our own step back.
      if (selfPopRef.current) {
        selfPopRef.current = false
        return
      }

      if (pendingBackRef.current !== null) {
        // Back was pressed mid-exit and took our step, so don't take another.
        pendingBackRef.current = null
        return
      }

      const live = entriesRef.current.filter(entry => !entry.exiting)
      if (live.length === 0) return

      // Still on our entry.
      if (event.state?.paneEntryId === live[live.length - 1].id) return

      // Back out of the card. Wait a tick, so react-router renders first.
      window.setTimeout(() => {
        const stillLive = entriesRef.current.filter(entry => !entry.exiting)
        if (stillLive.length === 0) return
        commit(entriesRef.current.map(entry => ({ ...entry, exiting: true })))
        stillLive.forEach(entry => entry.close?.())
        pendingBackRef.current = null
      }, 0)
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [commit])

  // The base changed, so nothing is left to sit on.
  const previousBaseKey = useRef(baseKey)
  useEffect(() => {
    if (previousBaseKey.current === baseKey) return
    previousBaseKey.current = baseKey
    beginExit(0)
  }, [baseKey, beginExit])

  // Phones have no deck, so close it. The base card stays.
  useEffect(() => {
    if (isDesktop) return
    beginExit(0)
  }, [isDesktop, beginExit])

  useEffect(() => () => {
    // Never go back from a cleanup; unmounting means a real navigation.
    pendingBackRef.current = null
  }, [])

  const liveCount = entries.filter(entry => !entry.exiting).length

  const livePanes = useMemo(
    () => entries.filter(entry => !entry.exiting).map(entry => entry.pane),
    [entries]
  )
  const notifyEntries = useRef(onEntriesChange)
  notifyEntries.current = onEntriesChange
  useEffect(() => {
    notifyEntries.current?.(livePanes)
  }, [livePanes])

  const api = useMemo<PaneStackApi>(() => ({
    canPush: isDesktop,
    push,
    pop,
    closeAll
  }), [isDesktop, push, pop, closeAll])

  const baseSlot = useMemo<DeckSlot>(() => ({
    above: Math.min(liveCount, MAX_PANE_STACK_DEPTH),
    role: 'base',
    registerClose: registerBaseClose,
    onCloseAll: closeAll
  }), [liveCount, registerBaseClose, closeAll])

  return (
    <PaneStackContext.Provider value={api}>
      {/* Paint order comes from deckZ, not from here. */}
      <DeckSlotContext.Provider value={baseSlot}>
        {children}
      </DeckSlotContext.Provider>
      {entries.map((entry, index) => (
        <PaneSlot
          key={entry.id}
          entry={entry}
          above={Math.min(liveCount - 1 - index, MAX_PANE_STACK_DEPTH)}
          onBack={pop}
          onCloseAll={closeAll}
          onClosed={handleCardClosed}
          onRegisterClose={registerCardClose}
        />
      ))}
    </PaneStackContext.Provider>
  )
}

interface PaneSlotProps {
  entry: PaneEntry
  above: number
  onBack: () => void
  onCloseAll: () => void
  onClosed: (id: number) => void
  onRegisterClose: (id: number, close: (() => void) | null) => void
}

function PaneSlot({ entry, above, onBack, onCloseAll, onClosed, onRegisterClose }: PaneSlotProps) {
  const id = entry.id
  const registerClose = useCallback(
    (close: (() => void) | null) => onRegisterClose(id, close),
    [onRegisterClose, id]
  )
  const handleClose = useCallback(() => onClosed(id), [onClosed, id])

  const slot = useMemo<DeckSlot>(() => ({
    above: Math.max(above, 0),
    role: 'pushed',
    registerClose,
    onBack,
    onCloseAll
  }), [above, registerClose, onBack, onCloseAll])

  return (
    <DeckSlotContext.Provider value={slot}>
      <PaneCard pane={entry.pane} onClose={handleClose} />
    </DeckSlotContext.Provider>
  )
}
