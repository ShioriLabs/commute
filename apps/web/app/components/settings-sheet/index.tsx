import { CloseButton } from '@headlessui/react'
import { XIcon } from '@phosphor-icons/react'
import SettingsList from './settings-list'
import BackTitlePage from '~/components/back-title-page'

const CLOSE_CLASS = 'rounded-full leading-0 flex items-center justify-center w-8 h-8 shrink-0 cursor-pointer'

// `onClose`: shown in desktop home's pane, which scrolls the page; without it this
// is the sheet's own scroller and closes through the Dialog.
export default function SettingsSheet({ onClose }: { onClose?: () => void }) {
  return (
    <section className={onClose ? 'bg-ground w-full min-h-screen pb-8' : 'bg-ground w-screen h-full overflow-y-auto pb-8 [scrollbar-gutter:stable]'}>
      <BackTitlePage
        title="Pengaturan"
        trailing={onClose
          ? (
              <button type="button" onClick={onClose} aria-label="Tutup halaman pengaturan" className={CLOSE_CLASS}>
                <XIcon weight="bold" className="w-6 h-6" />
              </button>
            )
          : (
              <CloseButton aria-label="Tutup halaman pengaturan" className={CLOSE_CLASS} aria-expanded="false">
                <XIcon weight="bold" className="w-6 h-6" />
              </CloseButton>
            )}
      >
        <div className="max-w-3xl mx-auto">
          <SettingsList />
        </div>
      </BackTitlePage>
    </section>
  )
}
