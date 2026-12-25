import BackTitlePage from '~/components/back-title-page'
import PageMain from '../../../components/page-main'
import { usePageClose } from '~/hooks/page-close'
/* eslint-disable @stylistic/jsx-one-expression-per-line */

export function meta() {
  return [
    { title: 'Atribusi Aset Kreatif - Commute' }
  ]
}

export default function CreativeAssetsAttributionsSettingsPage() {
  const handleBack = usePageClose('/settings/legal')
  return (
    <PageMain className="overflow-x-clip">
      <article className="bg-ground w-full min-h-screen pb-8">
        <BackTitlePage title="Atribusi Aset Kreatif" onBack={handleBack}>
          <div className="mt-8 px-8 text-sm wrap-break-word max-w-3xl mx-auto">
            <p>
              <b>Commute</b> menggunakan aset-aset kreatif berikut untuk memberikan sentuhan ajaib dari sisi visual. Kami berterima kasih kepada para kreator yang telah menyediakan aset-aset ini secara terbuka untuk digunakan oleh publik.
            </p><br />
            <ul className="flex flex-col gap-2">
              <li>
                <article>
                  <h1 className="font-semibold">Irasutoya</h1>
                  <a href="https://www.irasutoya.com/" target="_blank" className="text-blue-700">https://www.irasutoya.com</a>
                  <p>Kami menggunakan beberapa gambar <i>clipart</i> dari Irasutoya sesuai dengan ketentuan penggunaan yang berlaku</p>
                  <p>
                    © Takashi Mifune<br />
                    Lisensi lengkap bisa dilihat di <a href="https://www.irasutoya.com/p/terms.html" target="_blank" className="text-blue-700">https://www.irasutoya.com/p/terms.html</a>
                  </p>
                </article>
              </li>
              <li>
                <article>
                  <h1 className="font-semibold">Phosphor Icons</h1>
                  <a href="https://phosphoricons.com/" target="_blank" className="text-blue-700">https://phosphoricons.com/</a>
                  <p>Ikon pada Aplikasi Kami menggunakan ikon dari koleksi Phosphor Icons</p>
                  <p>
                    © Helena Zhang, Tobias Fried<br />
                    Lisensi lengkap bisa dilihat di <a href="https://github.com/phosphor-icons/core/blob/main/LICENSE" target="_blank" className="text-blue-700">https://github.com/phosphor-icons/core/blob/main/LICENSE</a>
                  </p>
                </article>
              </li>
              <li>
                <article>
                  <h1 className="font-semibold">Plus Jakarta Sans</h1>
                  <a href="https://github.com/tokotype/PlusJakartaSans" target="_blank" className="text-blue-700">https://github.com/tokotype/PlusJakartaSans</a>
                  <p>Font pada Aplikasi Kami menggunakan Plus Jakarta Sans yang terlihat modern dan menunjukkan semangat "Kota Kolaborasi"-nya Pemerintah DKI Jakarta</p>
                  <p>
                    © Gumpita Rahayu dari Tokotype<br />
                    Lisensi lengkap bisa dilihat di <a href="https://github.com/tokotype/PlusJakartaSans/blob/master/OFL.txt" target="_blank" className="text-blue-700">https://github.com/tokotype/PlusJakartaSans/blob/master/OFL.txt</a>
                  </p>
                </article>
              </li>
            </ul>
          </div>
        </BackTitlePage>
      </article>
    </PageMain>
  )
}
