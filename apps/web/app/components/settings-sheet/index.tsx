import { CloseButton } from '@headlessui/react'
import { PushPinSimpleIcon, ArchiveIcon, FilesIcon, InfoIcon, XIcon, DownloadSimpleIcon, GearIcon, DatabaseIcon, HandHeartIcon, AndroidLogoIcon } from '@phosphor-icons/react'
import SettingsItem, { SettingsGroup } from './settings-item'
import BackTitlePage from '~/components/back-title-page'
import { useInstall } from '~/contexts/installable'

declare const __APP_VERSION__: string

const ICON = 'w-5 h-5 shrink-0 text-slate-700'

export default function SettingsSheet() {
  const { isInstallable, showIOSInstructions } = useInstall()

  return (
    <section className="bg-white w-screen h-full overflow-y-auto pb-8 [scrollbar-gutter:stable]">
      <BackTitlePage
        title="Pengaturan"
        trailing={(
          <CloseButton
            aria-label="Tutup halaman pengaturan"
            className="rounded-full leading-0 flex items-center justify-center w-8 h-8 shrink-0 cursor-pointer"
            aria-expanded="false"
          >
            <XIcon weight="bold" className="w-6 h-6" />
          </CloseButton>
        )}
      >
        <div className="max-w-3xl mx-auto flex flex-col gap-4">
          <SettingsGroup>
            <SettingsItem to="/settings/saved-stations">
              <PushPinSimpleIcon weight="fill" className={ICON} />
              Disimpan
            </SettingsItem>
            <SettingsItem to="/settings/manage-data">
              <ArchiveIcon weight="fill" className={ICON} />
              Atur Data
            </SettingsItem>
            <SettingsItem to="/settings/installation">
              {isInstallable || showIOSInstructions
                ? (
                    <>
                      <DownloadSimpleIcon weight="fill" className={ICON} />
                      Instal Commute
                    </>
                  )
                : (
                    <>
                      <GearIcon weight="fill" className={ICON} />
                      Status Instalasi
                    </>
                  )}
            </SettingsItem>
          </SettingsGroup>
          <SettingsGroup>
            <SettingsItem to="/settings/support">
              <HandHeartIcon weight="fill" className={ICON} />
              Dukung Commute
            </SettingsItem>
            <SettingsItem to="/settings/android-closed-test">
              <AndroidLogoIcon weight="fill" className={ICON} />
              Ikut Closed Test Android
            </SettingsItem>
            <SettingsItem href="https://data.commute.shiorilabs.id">
              <DatabaseIcon weight="fill" className={ICON} />
              Commute Data Platform
            </SettingsItem>
          </SettingsGroup>
          <SettingsGroup>
            <SettingsItem to="/settings/about">
              <InfoIcon weight="fill" className={ICON} />
              Tentang Commute
            </SettingsItem>
            <SettingsItem to="/settings/legal">
              <FilesIcon weight="fill" className={ICON} />
              Legal & Atribusi
            </SettingsItem>
          </SettingsGroup>
          <span className="block px-8 font-mono text-xs text-slate-400">
            @commute/web
            {' '}
            {__APP_VERSION__}
          </span>
        </div>
      </BackTitlePage>
    </section>
  )
}
