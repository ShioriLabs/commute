import SettingsSheet from '~/components/settings-sheet'
import { usePageClose } from '~/hooks/page-close'

export function meta() {
  return [
    { title: 'Pengaturan - Commute' }
  ]
}

/** The page when loaded directly. A sheet on phones, home's panel on desktop. */
export default function SettingsPage() {
  const close = usePageClose('/')
  return (
    <main data-ground>
      <SettingsSheet onClose={close} />
    </main>
  )
}
