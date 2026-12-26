import { createContext, useContext } from 'react'
import type { PaneDescriptor } from './model'

// Two contexts: the api is stable, the slot changes on every push and pop.

export interface PaneStackApi {
  /** Whether a push would work. Links use it to pick push or navigate. */
  canPush: boolean
  /** Push a card. False means navigate instead. Focus returns to `trigger` on pop. */
  push: (pane: PaneDescriptor, trigger: HTMLElement | null) => boolean
  /** Remove the top card. */
  pop: () => void
  /** Close every card, the base too. */
  closeAll: () => void
}

/** Null without a deck, so links on standalone routes navigate. */
export const PaneStackContext = createContext<PaneStackApi | null>(null)

export function usePaneStack(): PaneStackApi | null {
  return useContext(PaneStackContext)
}

export interface DeckSlot {
  /** Cards on top of this one. 0 is the top. */
  above: number
  /** `base` closes as the map says; `pushed` cards can be popped. */
  role: 'base' | 'pushed'
  /** Give the provider the animated close; flipping `open` skips the exit. Null when no longer in charge. */
  registerClose?: (close: (() => void) | null) => void
  /** Pop this card. Pushed cards only. */
  onBack?: () => void
  /** Close everything. */
  onCloseAll?: () => void
}

/** The default, for a pane without a deck. */
const BASE_SLOT: DeckSlot = { above: 0, role: 'base' }

export const DeckSlotContext = createContext<DeckSlot>(BASE_SLOT)

export function useDeckSlot(): DeckSlot {
  return useContext(DeckSlotContext)
}
