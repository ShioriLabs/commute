import SettingsSheet from '~/components/settings-sheet'
import { usePageClose } from '~/hooks/page-close'

export function meta() {
  return [
    { title: 'Pengaturan - Commute' }
  ]
}

// Loaded directly it is a page. From phone home it is the sheet (nav-buttons/settings.tsx),
// and desktop home shows the same list in its panel.
export default function SettingsPage() {
  const close = usePageClose('/')
  return (
    <main data-ground>
      <SettingsSheet onClose={close} />
    </main>
  )
}
