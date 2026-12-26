import type { ReactNode } from 'react'
import BackTitlePage from '~/components/back-title-page'
import PageMain from '~/components/page-main'
import { KBD_CLASS, SEARCH_KEYS } from '~/components/search-hotkey-hint'
import { SettingsGroup } from '~/components/settings-sheet/settings-item'
import { usePageClose } from '~/hooks/page-close'
import { setMapShortcut, useMapShortcut } from '~/lib/shortcuts'

export function meta() {
  return [
    { title: 'Pintasan Keyboard - Commute' }
  ]
}

const ROW_CLASS = 'px-4 py-3 min-h-14 flex items-center gap-3 text-base font-semibold'

function Keys({ children }: { children: ReactNode }) {
  return <kbd className={`${KBD_CLASS} ml-auto bg-raised text-slate-700`}>{children}</kbd>
}

export default function ShortcutSettingsPage() {
  const handleBack = usePageClose('/settings')
  const mapShortcut = useMapShortcut()

  return (
    <PageMain className="bg-ground w-full min-h-screen pb-8">
      <BackTitlePage title="Pintasan Keyboard" onBack={handleBack}>
        <div className="max-w-3xl mx-auto">
          <SettingsGroup>
            <li>
              <label className={`${ROW_CLASS} cursor-pointer`}>
                Buka Peta
                <Keys>M</Keys>
                <input
                  type="checkbox"
                  role="switch"
                  checked={mapShortcut}
                  onChange={event => setMapShortcut(event.target.checked)}
                  className="w-5 h-5 shrink-0 accent-brand cursor-pointer"
                />
              </label>
            </li>
            <li className={ROW_CLASS}>
              Commute Console
              <Keys>{SEARCH_KEYS()}</Keys>
            </li>
          </SettingsGroup>
        </div>
      </BackTitlePage>
    </PageMain>
  )
}
