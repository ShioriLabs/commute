import { createMapView, parseMap } from '@commute/bunmo-renderer'
import galacticRailroad from '@commute/bunmo-renderer/fixtures/galactic-railroad.json'

// The renderer on its own, without the editor or React. Only served in development.
const status = document.querySelector('p')!
const map = parseMap(galacticRailroad)
const view = createMapView(document.querySelector('canvas')!, map, {
  onTap(tap) {
    view.select(tap?.kind === 'station' ? tap.id : null)
    if (!tap) status.textContent = 'Nothing there'
    else if (tap.kind === 'line') status.textContent = map.lines.find(l => l.id === tap.id)!.name
    else status.textContent = `${tap.name.replace(/\s+/g, ' ')} (${tap.ref ?? 'no ID'})`
  },
  onError(message) {
    status.textContent = message
  }
})

// For trying things in the console.
Object.assign(window, { view, parseMap })
