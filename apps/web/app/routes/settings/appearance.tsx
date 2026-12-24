import { FlaskIcon } from '@phosphor-icons/react'
import { haptic } from 'utils/haptics'
import BackTitlePage from '~/components/back-title-page'
import PageMain from '~/components/page-main'
import { SettingsGroup } from '~/components/settings-sheet/settings-item'
import { setDarkMap, setThemeMode, useDarkMap, useThemeMode, type ThemeMode } from '~/lib/theme'

export function meta() {
  return [
    { title: 'Tema - Commute' }
  ]
}

const OPTIONS: { mode: ThemeMode, label: string, detail?: string }[] = [
  { mode: 'system', label: 'Ngikutin Perangkat', detail: 'Ngikutin apa kata perangkat kamu aja temanya' },
  { mode: 'light', label: 'Terang' },
  { mode: 'dark', label: 'Gelap' },
  { mode: 'black', label: 'Hitam', detail: 'Biar hemat baterai buat hape OLED' }
]

export default function AppearanceSettingsPage() {
  const current = useThemeMode()
  const darkMap = useDarkMap()

  return (
    <PageMain className="bg-ground w-full min-h-screen pb-8">
      <BackTitlePage title="Tema" onBack={() => history.back()}>
        <fieldset className="max-w-3xl mx-auto flex flex-col gap-4">
          <legend className="sr-only">Tema</legend>
          <SettingsGroup>
            {OPTIONS.map(({ mode, label, detail }) => (
              <li key={mode}>
                <label className="px-4 py-3 min-h-14 flex items-center gap-3 cursor-pointer">
                  <span className="flex-1 min-w-0 flex flex-col">
                    <span className="text-base font-semibold leading-5">{label}</span>
                    {detail ? <span className="text-xs font-semibold text-slate-600">{detail}</span> : null}
                  </span>
                  <input
                    type="radio"
                    name="theme"
                    value={mode}
                    checked={current === mode}
                    onChange={() => {
                      haptic()
                      setThemeMode(mode)
                    }}
                    className="w-5 h-5 shrink-0 accent-brand cursor-pointer"
                  />
                </label>
              </li>
            ))}
          </SettingsGroup>
          <SettingsGroup>
            <li>
              <label className="px-4 py-3 min-h-14 flex items-center gap-3 cursor-pointer">
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className="text-base font-semibold leading-5">
                    Peta Gelap
                    <span className="ml-1.5 rounded-full bg-amber-400 text-ink px-2 py-0.5 text-xs font-bold">Experimental</span>
                  </span>
                  <span className="text-xs font-semibold text-slate-600">Peta Integrasi ikut gelap di tema gelap/hitam</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={darkMap}
                  onChange={(event) => {
                    haptic()
                    setDarkMap(event.target.checked)
                  }}
                  className="w-5 h-5 shrink-0 accent-brand cursor-pointer"
                />
              </label>
            </li>
          </SettingsGroup>
          <div className="mx-4 p-4 rounded-2xl bg-amber-50 text-amber-950 flex items-start gap-3 text-sm font-semibold">
            <span className="h-lh flex items-center shrink-0"><FlaskIcon weight="fill" aria-hidden className="w-5 h-5" /></span>
            <p>
              <span className="mr-1.5 rounded-full bg-amber-400 text-ink px-2 py-0.5 text-xs font-bold">BETA</span>
              Beberapa tampilan di mode gelap/hitam masih belum oke banget
              <a href="https://tally.so/r/68BvJe?halaman=Tema" target="_blank" rel="noreferrer" className="block w-fit underline">Berikan Masukan</a>
            </p>
          </div>
        </fieldset>
      </BackTitlePage>
    </PageMain>
  )
}
