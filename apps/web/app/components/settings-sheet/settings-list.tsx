import { PushPinSimpleIcon, ArchiveIcon, FilesIcon, InfoIcon, DownloadSimpleIcon, GearIcon, HouseIcon, DatabaseIcon, HandHeartIcon, AndroidLogoIcon, PaletteIcon, WarningCircleIcon, KeyboardIcon } from '@phosphor-icons/react'
import { useContext } from 'react'
import clsx from 'clsx'
import SettingsItem, { SettingsGroup, SettingsListContext } from './settings-item'
import { useInstall } from '~/contexts/installable'
import { useIsDesktop } from '~/hooks/is-desktop'
import { reportIssueUrl } from '~/lib/report-issue'

declare const __APP_VERSION__: string

const ICON = 'w-5 h-5 shrink-0 text-slate-700'

/** The settings rows and the version, for the sheet and the panel. */
export default function SettingsList() {
  const { isInstallable, showIOSInstructions } = useInstall()
  const isDesktop = useIsDesktop()
  const inPanel = useContext(SettingsListContext) !== null

  return (
    <div className="w-full max-w-3xl mx-auto flex flex-col gap-4">
      <SettingsGroup>
        <SettingsItem to="/settings/saved-stations">
          <PushPinSimpleIcon weight="fill" className={ICON} />
          Disimpan
        </SettingsItem>
        <SettingsItem to="/settings/commute-places">
          <HouseIcon weight="fill" className={ICON} />
          Rumah & Tujuan
        </SettingsItem>
        <SettingsItem to="/settings/appearance">
          <PaletteIcon weight="fill" className={ICON} />
          Tema
        </SettingsItem>
        {isDesktop
          ? (
              <SettingsItem to="/settings/shortcuts">
                <KeyboardIcon weight="fill" className={ICON} />
                Pintasan Keyboard
              </SettingsItem>
            )
          : null}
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
        <SettingsItem to="/settings/android-prereg">
          <AndroidLogoIcon weight="fill" className={ICON} />
          Pra-daftar Android
        </SettingsItem>
        <SettingsItem href="https://data.commute.shiorilabs.id">
          <DatabaseIcon weight="fill" className={ICON} />
          Commute Data Platform
        </SettingsItem>
        <SettingsItem href={reportIssueUrl()}>
          <WarningCircleIcon weight="fill" className={ICON} />
          Laporkan Masalah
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
      <span className={clsx('block font-mono text-xs text-slate-600', inPanel ? 'px-4' : 'px-8')}>
        @commute/web
        {' '}
        {__APP_VERSION__}
      </span>
    </div>
  )
}
