import { type RouteConfig, index, layout, route } from '@react-router/dev/routes'
import { IS_LITE_BUILD } from '../scripts/lite-flag'

/**
 * Every route in both builds; pruning them would break links in lite. See app/lib/exit-links.ts.
 * Temukan and Settings are home's children, for the desktop pane.
 */
const homeChildren = [
  route('search', 'routes/search.tsx'),
  route('settings', 'routes/settings/index.tsx'),
  route('settings/saved-stations', 'routes/settings/saved-stations.tsx'),
  route('settings/commute-places', 'routes/settings/commute-places.tsx'),
  route('settings/appearance', 'routes/settings/appearance.tsx'),
  route('settings/shortcuts', 'routes/settings/shortcuts.tsx'),
  route('settings/manage-data', 'routes/settings/manage-data.tsx'),
  route('settings/installation', 'routes/settings/installation/index.tsx'),
  route('settings/legal', 'routes/settings/legal/index.tsx'),
  route('settings/legal/privacy-policy', 'routes/settings/legal/privacy-policy.tsx'),
  route('settings/legal/terms-conditions', 'routes/settings/legal/terms-conditions.tsx'),
  route('settings/legal/oss-attributions', 'routes/settings/legal/oss-attributions.tsx'),
  route('settings/legal/creative-assets-attributions', 'routes/settings/legal/creative-assets-attributions.tsx'),
  route('settings/legal/data-attributions', 'routes/settings/legal/data-attributions.tsx'),
  route('settings/about', 'routes/settings/about.tsx'),
  route('settings/support', 'routes/settings/support.tsx'),
  route('settings/android-prereg', 'routes/settings/android-prereg.tsx')
]

export default [
  layout('layouts/default.tsx', [
    // In lite, `/` is the map, not a redirect. The id is needed; a file used twice fails the build.
    ...(IS_LITE_BUILD
      ? [index('routes/map.tsx', { id: 'map-index' }), layout('routes/home.tsx', homeChildren)]
      : [route('', 'routes/home.tsx', homeChildren)]),
    route('settings/android-closed-test', 'routes/legacy-android-closed-test.tsx'),
    route('fare', 'routes/fare.tsx'),
    route('map', 'routes/map.tsx'),
    route('stations/:operator/:code', 'routes/station.tsx'),
    route('stations/:operator/:code/timetable', 'routes/timetable.tsx'),
    route('hubs/:slug', 'routes/hub.tsx'),
    route('lines/:operator/:lineCode', 'routes/line.tsx')
  ])
] satisfies RouteConfig
