import SettingsItem, { SettingsGroup } from '~/components/settings-sheet/settings-item'
import BackTitlePage from '~/components/back-title-page'
import PageMain from '../../../components/page-main'
import { usePageClose } from '~/hooks/page-close'

export function meta() {
  return [
    { title: 'Legal & Atribusi - Commute' }
  ]
}

export default function LegalSettingsPage() {
  const handleBack = usePageClose('/settings')
  return (
    <PageMain className="bg-ground w-full min-h-screen pb-8">
      <BackTitlePage title="Legal & Atribusi" onBack={handleBack}>
        <div className="max-w-3xl mx-auto flex flex-col gap-4">
          <SettingsGroup>
            <SettingsItem to="/settings/legal/privacy-policy">
              Kebijakan Privasi
            </SettingsItem>
            <SettingsItem to="/settings/legal/terms-conditions">
              Syarat dan Ketentuan
            </SettingsItem>
          </SettingsGroup>
          <SettingsGroup>
            <SettingsItem to="/settings/legal/data-attributions">
              Atribusi Data
            </SettingsItem>
            <SettingsItem to="/settings/legal/oss-attributions">
              Atribusi Kode Sumber Terbuka
            </SettingsItem>
            <SettingsItem to="/settings/legal/creative-assets-attributions">
              Atribusi Aset Kreatif
            </SettingsItem>
          </SettingsGroup>
        </div>
      </BackTitlePage>
    </PageMain>
  )
}
