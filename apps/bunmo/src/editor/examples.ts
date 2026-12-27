import { parseMap } from '@commute/bunmo-renderer/editor'
import { getState, kept, replaceMap, set } from './store'

interface Example {
  name: string
  about: string
  load: () => Promise<{ default: unknown }>
}

export const EXAMPLES: Example[] = [
  { name: 'Greater Taichung', about: 'Trains, HSR, and metro', load: () => import('@commute/bunmo-renderer/fixtures/taichung-raya.json') },
  { name: 'Taipei Metro', about: 'A big network with branches', load: () => import('@commute/bunmo-renderer/fixtures/taipei.json') },
  { name: 'Glasgow Subway', about: 'One small loop', load: () => import('@commute/bunmo-renderer/fixtures/glasgow.json') },
  { name: 'BART If They Locked In', about: 'With an imaginary ring around the bay', load: () => import('@commute/bunmo-renderer/fixtures/bart-locked-in.json') },
  { name: 'Redwood Metro', about: 'A whole city from Cities: Skylines', load: () => import('@commute/bunmo-renderer/fixtures/redwood.json') },
  { name: 'Night on the Galactic Railroad', about: 'From Kenji Miyazawa’s novel', load: () => import('@commute/bunmo-renderer/fixtures/galactic-railroad.json') }
]

export async function openExample({ name, load }: Example, opened: () => void) {
  const { present } = getState().history
  try {
    const { default: raw } = await load()
    // Not over something drawn or opened in the meantime.
    if (getState().history.present !== present) return
    const doc = parseMap(raw)
    kept.add(doc)
    replaceMap(doc)
    opened()
  } catch {
    set({ notice: `${name} couldn’t be loaded, so check your connection and try again` })
  }
}
