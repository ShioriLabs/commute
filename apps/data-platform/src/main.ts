import './style.css'
import { NETWORK } from './network'
import { createGL } from './gl/context'
import {
  buildScene,
  HIGHLIGHT_CHAIN,
  MRT_FARE_FROM,
  MRT_FARE_TO
} from './scene/network-scene'
import { buildJpmScene } from './scene/jpm-scene'
import { createCamera } from './gl/camera'
import { createRenderer } from './gl/renderer'
import { bandLayout, buildBeats, viewportLayout, type BeatId } from './scroll/beats'
import { createSectionDirector } from './scroll/section-director'
import { createDeparturesFlyout } from './overlay/departures'
import { createFareTag } from './overlay/fare-tag'
import { createChainLabels } from './overlay/chain-labels'
import { createJpmTransfer } from './overlay/jpm-transfer'
import { createStationCard } from './overlay/station-card'
import { createAPIPanel } from './overlay/api-panel'
import { createRouteStrip } from './overlay/route-strip'
import { createCoveragePanel, toRailRoster, RAIL_OPERATOR_CYCLE } from './overlay/coverage-panel'
import { fetchManggaraiDepartures } from './data/departures-api'
import {
  fetchCorridorFare,
  fetchJourney,
  fetchOperators,
  fetchStationDetail,
  fetchStationTransfers
} from './data/network-api'
import { nextDepartures } from './data/next-departures'
import { buildLineDictionary } from './data/network-types'
import { applyLineColors } from './theme/line-colors'

// Start without WebGL and promote later, or the first paint flashes the wrong state.
document.documentElement.setAttribute('data-webgl', 'off')

// Needed without WebGL too.
applyLineColors()

// Scroll to the centre, where the director switches beats.
document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((link) => {
  link.addEventListener('click', (event) => {
    const id = link.getAttribute('href')?.slice(1)
    if (!id) return
    const target = document.getElementById(id)
    if (!target) return
    event.preventDefault()
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
})

function bootNetworkBackground(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#network-bg')
  if (!canvas) return

  const ctx = createGL(canvas)
  if (!ctx) {
    // Leave `data-webgl="off"`, which shows the static plates.
    return
  }
  document.documentElement.setAttribute('data-webgl', 'on')

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  const scene = buildScene()
  // Null when its stations leave the network; the beat is then skipped.
  const jpmScene = buildJpmScene(scene)

  // Below md:, content beats draw the map in a band at the top.
  const BAND_BREAKPOINT = 768
  const bandActive = (): boolean => window.innerWidth < BAND_BREAKPOINT
  const layouts = (): [ReturnType<typeof viewportLayout>, ReturnType<typeof viewportLayout>] => {
    const full = viewportLayout(window.innerWidth, window.innerHeight)
    return [full, bandActive() ? bandLayout(window.innerWidth) : full]
  }

  // Hero and footer stay full size. 'jpm-dka' must band too, or the map jumps mid-shot.
  const BANDED_BEATS = new Set<BeatId>(['jadwal', 'topologi', 'tarif', 'jpm', 'jpm-sud', 'jpm-dka', 'stasiun', 'rute', 'cakupan', 'api'])
  // For resizes; the director only reports changes.
  let activeBeatId: BeatId | null = null
  // Keep in step with the height transition in style.css.
  const BAND_TRANSITION_MS = 540

  function applyBand(id: BeatId): void {
    activeBeatId = id
    const on = bandActive() && BANDED_BEATS.has(id)
    const root = document.documentElement
    if (on === root.hasAttribute('data-map-band')) return
    if (on) root.setAttribute('data-map-band', '')
    else root.removeAttribute('data-map-band')

    // Refit the poses to the new shape. Use reframe(), since refresh() would loop back here.
    director.reframe()

    // Follow the box each frame, inside the renderer. A loop out here clears the canvas after each draw.
    renderer.resize()
    renderer.trackBox(BAND_TRANSITION_MS + 60)
  }

  const heroPose = buildBeats(scene, ...layouts())[0]!.pose

  const camera = createCamera(heroPose)
  camera.snap(heroPose)

  const overlayRoot = document.querySelector<HTMLElement>('#overlay-root')

  const manggarai = scene.stationWorld.get('KCI-MRI')
  const flyout
    = overlayRoot && manggarai
      ? createDeparturesFlyout(overlayRoot, manggarai, reduceMotion)
      : null

  // In the middle of the corridor, clear of both roundels.
  const fareA = scene.stationWorld.get(MRT_FARE_FROM)
  const fareB = scene.stationWorld.get(MRT_FARE_TO)
  /** The bar takes the line's colour from the network. */
  const mrtColor = NETWORK.lines.find(l => l.operator === 'MRTJ' && l.code === 'M')?.color
  const fareTag
    = overlayRoot && fareA && fareB
      ? createFareTag(
          overlayRoot,
          { x: (fareA.x + fareB.x) / 2, y: 0, z: (fareA.z + fareB.z) / 2 },
          reduceMotion,
          mrtColor
        )
      : null

  /** Codes on the highlighted chain, read from the station ids. */
  const chainLabels = overlayRoot
    ? createChainLabels(
        overlayRoot,
        HIGHLIGHT_CHAIN.flatMap((id) => {
          const world = scene.stationWorld.get(id)
          return world ? [{ code: id.split('-')[1] ?? id, world }] : []
        }),
        reduceMotion
      )
    : null

  // Both anchor to Rasuna Said, so never show them together.
  const rasuna = scene.stationWorld.get('LRTJBDB-RAS')
  const stationCard
    = overlayRoot && rasuna
      ? createStationCard(overlayRoot, rasuna, reduceMotion)
      : null
  const apiPanel
    = overlayRoot && rasuna
      ? createAPIPanel(
          overlayRoot,
          document.querySelector<HTMLElement>('[data-api-dock]'),
          rasuna,
          reduceMotion
        )
      : null

  // The transfer leg, and a plate at each end.
  const jpmTransfer
    = overlayRoot && jpmScene
      ? createJpmTransfer(
          overlayRoot,
          document.querySelector<HTMLElement>('[data-jpm-dock]'),
          jpmScene.span,
          jpmScene.ends,
          reduceMotion
        )
      : null

  // Anchor to the interchange; on the map the two legs touch, so the walk needs a name.
  const interchange = scene.stationWorld.get('LRTJBDB-CKK')
  const routeStrip
    = overlayRoot && interchange
      ? createRouteStrip(
          overlayRoot,
          document.querySelector<HTMLElement>('[data-rute-dock]'),
          interchange,
          reduceMotion
        )
      : null

  // Not anchored; it covers the whole network.
  const coveragePanel = overlayRoot
    ? createCoveragePanel(
        overlayRoot,
        document.querySelector<HTMLElement>('[data-cakupan-dock]'),
        reduceMotion
      )
    : null

  const renderer = createRenderer({
    gl: ctx.gl,
    canvas,
    scene,
    camera,
    reduceMotion,
    jpm: jpmScene,
    onFrame: (frameCtx) => {
      flyout?.update(frameCtx)
      fareTag?.update(frameCtx)
      chainLabels?.update(frameCtx)
      stationCard?.update(frameCtx)
      apiPanel?.update(frameCtx)
      jpmTransfer?.update(frameCtx)
      routeStrip?.update(frameCtx)
      coveragePanel?.update(frameCtx)
    }
  })

  // Load near the beat, refresh on each return.
  let departuresLoaded = false
  function loadDepartures(): void {
    if (!flyout) return
    flyout.setState({ kind: 'loading' })
    // The timetable names lines by key; /operators resolves them.
    Promise.all([fetchManggaraiDepartures(), fetchOperators()])
      .then(([timetable, operators]) => {
        const rows = nextDepartures(timetable, 4, buildLineDictionary(operators))
        flyout.setState(rows.length ? { kind: 'ready', rows } : { kind: 'empty' })
      })
      .catch(() => flyout.setState({ kind: 'error' }))
  }

  let fareLoaded = false
  function loadFare(): void {
    if (!fareTag) return
    fareTag.setState({ kind: 'loading' })
    fetchCorridorFare()
      .then((fare) => {
        fareTag.setState({ kind: 'ready', fare })
      })
      .catch(() => fareTag.setState({ kind: 'error' }))
  }

  // One fetch for both panels. Transfers are optional.
  let stationLoaded = false
  function loadStation(): void {
    stationCard?.setState({ kind: 'loading' })
    apiPanel?.setState({ kind: 'loading' })
    fetchStationDetail()
      .then(async (station) => {
        apiPanel?.setState({ kind: 'ready', station })
        const transfers = await fetchStationTransfers().catch(() => [])
        stationCard?.setState({ kind: 'ready', station, transfers })
      })
      .catch(() => {
        // Both have their own fallback.
        stationCard?.setState({ kind: 'error' })
        apiPanel?.setState({ kind: 'error' })
      })
  }

  let journeyLoaded = false
  function loadJourney(): void {
    if (!routeStrip) return
    routeStrip.setState({ kind: 'loading' })
    fetchJourney()
      .then((route) => {
        routeStrip.setState({ kind: 'ready', route })
      })
      .catch(() => routeStrip.setState({ kind: 'error' }))
  }

  let operatorsLoaded = false
  function loadOperators(): void {
    if (!coveragePanel) return
    coveragePanel.setState({ kind: 'loading' })
    fetchOperators()
      .then((operators) => {
        /** Skip lines the map doesn't draw. */
        const drawn = new Set(NETWORK.lines.map(l => `${l.operator}:${l.code}`))
        coveragePanel.setState({ kind: 'ready', operators: toRailRoster(operators, drawn) })
      })
      .catch(() => coveragePanel.setState({ kind: 'error' }))
  }

  const director = createSectionDirector({
    camera,
    renderer,
    reduceMotion,
    // Poses depend on the aspect ratio.
    buildBeats: () => buildBeats(scene, ...layouts(), jpmScene),
    onActiveBeat: (id) => {
      // Band first; the overlays project against its box.
      applyBand(id)

      const onJadwal = id === 'jadwal'
      flyout?.setVisible(onJadwal)
      if (onJadwal && !departuresLoaded) {
        departuresLoaded = true
        loadDepartures()
      }

      const onTarif = id === 'tarif'
      fareTag?.setVisible(onTarif)
      if (onTarif && !fareLoaded) {
        fareLoaded = true
        loadFare()
      }

      // Only on this beat, to avoid clutter.
      chainLabels?.setVisible(id === 'topologi')
      // Never both; they share a roundel.
      stationCard?.setVisible(id === 'stasiun')
      apiPanel?.setVisible(id === 'api')
      // Visible for the whole shot, both halves.
      jpmTransfer?.setVisible(id === 'jpm' || id === 'jpm-sud' || id === 'jpm-dka')

      // Load before the reader arrives. The API panel reads the same response.
      if ((id === 'tarif' || id === 'stasiun' || id === 'api') && !stationLoaded) {
        stationLoaded = true
        loadStation()
      }

      const onRute = id === 'rute'
      routeStrip?.setVisible(onRute)
      // Load one beat early.
      if ((id === 'stasiun' || onRute) && !journeyLoaded) {
        journeyLoaded = true
        loadJourney()
      }

      const onCakupan = id === 'cakupan'
      coveragePanel?.setVisible(onCakupan)
      // Load from the beat before.
      if ((onRute || onCakupan) && !operatorsLoaded) {
        operatorsLoaded = true
        loadOperators()
      }
    },
    // Keep the roster in step with the lit lines.
    onHighlightSet: (highlight) => {
      const step = RAIL_OPERATOR_CYCLE.find(o => o.highlight === highlight)
      if (step) coveragePanel?.setActiveOperator(step.code)
    }
  })

  window.addEventListener('resize', () => {
    // Check the band first; the director doesn't report a resize on the same beat.
    if (activeBeatId) applyBand(activeBeatId)
    renderer.resize()
    director.refresh()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) renderer.stop()
    else renderer.start()
  })

  director.start()
  renderer.start()

  // For browser checks.
  if (import.meta.env.DEV) {
    (window as unknown as { __commute?: unknown }).__commute = {
      camera,
      renderer,
      scene,
      jpmScene,
      director,
      loadDepartures,
      loadFare,
      loadStation
    }
  }
}

bootNetworkBackground()
