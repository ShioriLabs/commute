import BackTitlePage from '~/components/back-title-page'
import PageMain from '../../../components/page-main'
import { usePageClose } from '~/hooks/page-close'
/* eslint-disable @stylistic/jsx-one-expression-per-line */

export function meta() {
  return [
    { title: 'Kebijakan Privasi - Commute' }
  ]
}

export default function PrivacyPolicySettingsPage() {
  const handleBack = usePageClose('/settings/legal')
  return (
    <PageMain className="overflow-x-clip">
      <article className="bg-ground w-full min-h-screen pb-8">
        <BackTitlePage title="Kebijakan Privasi" onBack={handleBack}>
          <div className="mt-8 px-8 text-sm max-w-3xl mx-auto">
            <p className="text-sm font-semibold">
              Efektif Sejak 25 Desember 2026
            </p>
            <br />
            <br />
            <p>
              <b>Shiori Labs</b> (selanjutnya "Kami") berkomitmen untuk menjaga privasi Anda sebagai pengguna aplikasi <b>Commute</b> (selanjutnya "Aplikasi").<br />
              Kami tidak mengumpulkan data pribadi Anda secara langsung, namun Mitra analitik Kami mungkin menyimpan data non-pribadi untuk keperluan analitik.<br />
              Kebijakan Privasi ini menjelaskan bagaimana Kami dan Mitra analitik Kami mengumpulkan, menggunakan, menyimpan, dan melindungi informasi pribadi Anda saat menggunakan Aplikasi.<br />
            </p>
            <br />
            <h2 className="font-bold text-base">1. Informasi yang Kami Kumpulkan</h2>
            <p>Kami tidak mengumpulkan informasi identitas pribadi secara langsung. Namun, Kami menggunakan <i>platform</i> <b>Cloudflare Web Analytics</b> dari Cloudflare (selanjutnya "Mitra Kami" atau "Cloudflare") yang secara otomatis mengumpulkan informasi non-pribadi seperti:</p>
            <ul className="list-disc ml-4 mt-1">
              <li>Alamat IP</li>
              <li>Informasi perangkat dan browser Anda</li>
              <li>Sistem operasi</li>
              <li>Negara asal berdasarkan IP</li>
              <li>Halaman yang dikunjungi dan waktu kunjungan</li>
            </ul><br />
            <p>Data ini dikumpulkan secara anonim dan digunakan hanya untuk keperluan analisis lalu lintas dan performa situs.</p>
            <br />
            <p>
              Jika Anda memilih <b>Laporkan masalah</b>, Aplikasi membuka formulir dari <b>Tally</b>. Formulir tersebut menerima tautan halaman yang Anda laporkan, termasuk stasiun asal dan tujuan jika Anda melaporkan sebuah rute.
              Isi laporan dan kontak (opsional) hanya Kami terima jika Anda mengirimkan formulirnya, dan hanya digunakan untuk menindaklanjuti laporan Anda.
            </p>
            <br />
            <h2 className="font-bold text-base">2. Penggunaan Data</h2>
            <p>Kami menggunakan data yang dikumpulkan oleh Mitra Kami untuk hal-hal seperti:</p>
            <ul className="list-disc ml-4 mt-1">
              <li>Analisis halaman yang sering dikunjungi</li>
              <li>Meningkatkan performa dan stabilitas Aplikasi</li>
              <li>Mengatur prioritas jalan berkembangnya Aplikasi</li>
              <li>Melindungi Aplikasi dari serangan siber</li>
            </ul><br />
            <p>Kami tidak akan menggunakan data tersebut untuk tujuan iklan, pelacakan, maupun menjualnya kepada pihak ketiga.</p>
            <br />
            <h2 className="font-bold text-base">3. Penyimpanan dan Keamanan</h2>
            <p>
              Semua data analitik disimpan oleh Cloudflare dan tunduk pada <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" className="text-blue-700 font-semibold">Kebijakan Privasi Cloudflare</a>. Kami tidak menyimpan data pengguna secara lokal di server Kami.<br />
              Laporan yang Anda kirim lewat formulir disimpan oleh Tally dan tunduk pada <a href="https://tally.so/help/privacy-policy" target="_blank" className="text-blue-700 font-semibold">Kebijakan Privasi Tally</a>.
            </p><br />
            <h2 className="font-bold text-base">4. Hak Pengguna</h2>
            <p>
              Karena data analitik dikumpulkan secara anonim dan tidak dapat dikaitkan langsung dengan identitas individu,
              Kami tidak menyimpan atau memproses data pribadi yang dapat diminta, diubah, atau dihapus oleh Pengguna.<br />
              Pengecualiannya adalah laporan yang Anda kirim lewat formulir. Anda dapat meminta Kami menghapusnya melalui kontak di bawah.
            </p><br />
            <h2 className="font-bold text-base">5. Perubahan Kebijakan</h2>
            <p>
              Kebijakan ini dapat diperbarui sewaktu-waktu tanpa pemberitahuan pasti. Perubahan signifikan akan diumumkan melalui Aplikasi dan halaman ini.
            </p><br />
            <h2 className="font-bold text-base">6. Informasi Kontak</h2>
            <p>
              Jika Anda memiliki pertanyaan mengenai privasi atau kebijakan ini, silakan hubungi Kami melalui:<br />
              Email: <a href="mailto:hai@shiorilabs.id" className="text-blue-700 font-semibold">hai@shiorilabs.id</a>
            </p>
          </div>
        </BackTitlePage>
      </article>
    </PageMain>
  )
}
