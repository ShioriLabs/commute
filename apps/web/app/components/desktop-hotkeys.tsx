import { useHotkey } from '@tanstack/react-hotkeys'
import { useLocation, useNavigate } from 'react-router'
import { useMapShortcut } from '~/lib/shortcuts'
import SearchConsole from './search-console'

/** Every keyboard shortcut. Loaded on its own, on desktop only, to keep the library out of the first load. */
export default function DesktopHotkeys() {
  return (
    <>
      <MapHotkey />
      <SearchConsole />
    </>
  )
}

/** M opens the map and closes it, like in games. */
function MapHotkey() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const onMap = pathname === '/map'
  useHotkey('M', () => {
    if (document.querySelector('[role="dialog"][data-headlessui-state~="open"]')) return
    // Press the real buttons, for their animations and the way back.
    const button = document.querySelector<HTMLElement>(onMap ? '[data-map-close]' : '[data-map-card]')
    if (button) button.click()
    else void navigate(onMap ? '/' : '/map')
    // Held down, it must not flicker.
  }, { enabled: useMapShortcut(), requireReset: true })
  return null
}
