/* eslint-disable @stylistic/jsx-one-expression-per-line */
import { Link } from 'react-router'
import BackTitlePage from '~/components/back-title-page'
import PageMain from '../../../components/page-main'
import { usePageClose } from '~/hooks/page-close'

export function meta() {
  return [
    { title: 'Syarat & Ketentuan - Commute' }
  ]
}

export default function TermsConditionsSettingsPage() {
  const handleBack = usePageClose('/settings/legal')
  return (
    <PageMain className="overflow-x-clip">
      <article className="bg-ground w-full min-h-screen pb-8">
        <BackTitlePage title="Syarat & Ketentuan" onBack={handleBack}>
          <div className="mt-8 px-8 text-sm max-w-3xl mx-auto">
            <p className="text-sm font-semibold">
              Efektif Sejak 6 Oktober 2026
            </p>
            <br />
            <br />
            <p>
              Dengan mengakses dan menggunakan Aplikasi Commute ("Aplikasi"), Anda menyetujui Syarat dan Ketentuan ini. Jika Anda tidak setuju, silakan hentikan penggunaan.
            </p>
            <br />
            <h2 className="font-bold text-base">1. Deskripsi Layanan</h2>
            <p>
              Commute adalah aplikasi <i>open-source</i> yang menyediakan informasi jadwal transportasi secara cepat dan efisien, tanpa perlu login atau pendaftaran.<br />
              Kami berusaha menyediakan informasi yang akurat berdasarkan jadwal yang diterbitkan oleh Operator, tetapi Kami tidak bisa menjamin keakuratan atau kelengkapan data yang ditampilkan.<br />
              Gunakan Aplikasi ini sebagaimana mestinya dan jangan salahin Kami kalau keretanya telat.
            </p><br />
            <h2 className="font-bold text-base">2. Lisensi dan Keterbukaan</h2>
            <p>
              Kode sumber Aplikasi ini dirilis di bawah <a href="https://github.com/ShioriLabs/commute/blob/main/LICENSE.md" target="_blank" className="font-semibold text-blue-700">Lisensi MIT</a>, yang artinya:
            </p>
            <ul className="mt-1 list-disc ml-4">
              <li>Anda bebas menggunakan, menyalin, memodifikasi, menyebarkan, atau membuat tiruan dari proyek ini;</li>
              <li>Asal menyertakan atribusi kepada pengembang aslinya (Shiori Labs);</li>
              <li>Dan tanpa jaminan apa pun.</li>
            </ul><br />
            <p>
              Kami dengan senang hati mendukung penggunaan dan kontribusi dari para Pengguna, selama mengikuti ketentuan lisensi tersebut.
            </p><br />
            <p>
              <b>PERINGATAN:</b> Lisensi hanya berlaku pada kode sumber Aplikasi ini.
              Untuk ketentuan penggunaan Data, silakan cek <Link to="/settings/legal/data-attributions" className="font-semibold text-blue-700">Atribusi Data</Link>.
              Untuk ketentuan penggunaan Aset Kreatif (termasuk, tapi tidak terbatas pada, gambar <i>clipart</i>), silakan cek <Link to="/settings/legal/creative-assets-attributions" className="font-semibold text-blue-700">Atribusi Aset Kreatif</Link>
            </p><br />
            <h2 className="font-bold text-base">3. Data dan Privasi</h2>
            <p>
              Kami tidak mengumpulkan data pribadi Anda secara langsung. Informasi non-pribadi seperti data penggunaan, catatan server, dan laporan galat mungkin dikumpulkan secara anonim oleh Mitra Kami, <b>Cloudflare</b> dan <b>Sentry</b>. Lokasi Anda diolah di perangkat dan tidak dikirim ke server Kami.<br />
              Lihat <Link to="/settings/legal/privacy-policy" className="font-semibold text-blue-700">Kebijakan Privasi</Link> untuk info lebih lanjut.
            </p><br />
            <h2 className="font-bold text-base">4. Batasan Tanggung Jawab</h2>
            <p>
              Aplikasi ini disediakan <b>sebagaimana adanya (as-is)</b> tanpa jaminan. Kami <b>tidak bertanggung jawab atas kerugian atau kerusakan</b> yang timbul akibat penggunaan Aplikasi ini, baik secara langsung maupun tidak langsung.
            </p><br />
            <h2 className="font-bold text-base">5. Perubahan Aplikasi</h2>
            <p>
              Aplikasi ini mungkin berubah sewaktu-waktu, baik melalui update, fitur baru, atau perubahan data. Kami tidak wajib memberi tahu sebelumnya, tapi perubahan besar akan diumumkan melalui GitHub, Aplikasi atau kanal resmi Shiori Labs.
            </p><br />
            <h2 className="font-bold text-base">6. Hukum Yang Berlaku</h2>
            <p>
              Syarat ini tunduk pada hukum yang berlaku di Republik Indonesia. Walaupun Aplikasi ini <i>open-source</i> dan bisa dipakai siapa saja di mana saja, Kami tetap beroperasi dari Indonesia.
            </p><br />
            <h2 className="font-bold text-base">7. Kontak</h2>
            <p>
              Punya pertanyaan, saran, atau pengen curhat kenapa Sudirman rame banget pas jam pulang kerja? Hubungi Kami:<br />
              Email: <a href="mailto:hai@shiorilabs.id" className="text-blue-700 font-semibold">hai@shiorilabs.id</a><br />
              Repo: <a href="https://github.com/ShioriLabs/commute" className="text-blue-700 font-semibold">ShioriLabs/commute</a><br />
              Laman Web: <a href="https://shiorilabs.id" className="text-blue-700 font-semibold">shiorilabs.id</a>
            </p>
          </div>
        </BackTitlePage>
      </article>
    </PageMain>
  )
}
