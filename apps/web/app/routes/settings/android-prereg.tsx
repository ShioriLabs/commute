import BackTitlePage from '~/components/back-title-page'
import PageMain from '../../components/page-main'

export function meta() {
  return [
    { title: 'Pra-daftar Android - Commute' },
    { name: 'theme-color', content: '#FFFFFF' }
  ]
}

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=id.shiorilabs.commute&hl=id&gl=ID'

export default function AndroidPreregSettingsPage() {
  return (
    <PageMain className="bg-white w-full min-h-screen pb-8">
      <BackTitlePage title="Pra-daftar Android" onBack={() => history.back()}>
        <div className="mt-4 max-w-3xl mx-auto bg-white px-8">
          <h2 className="text-lg font-bold text-brand">Commute bentar lagi masuk Android</h2>
          <p className="mt-4">
            Commute versi Android bentar lagi rilis di Play Store nih. Yuk pra-daftar sekarang biar nanti langsung dikabarin Play Store kalau app-nya udah rilis!
          </p>
          <a href={PLAY_STORE_URL} target="_blank" rel="noreferrer" className="mt-6 inline-block">
            <img
              src="/img/google-play-prereg-badge.png"
              alt="Pradaftar di Google Play"
              width={243}
              height={72}
              className="h-18 w-auto"
            />
          </a>
        </div>
      </BackTitlePage>
    </PageMain>
  )
}
