import BackTitlePage from '~/components/back-title-page'
import PageMain from '../../../components/page-main'
import { usePageClose } from '~/hooks/page-close'
/* eslint-disable @stylistic/jsx-one-expression-per-line */

export function meta() {
  return [
    { title: 'Atribusi Kode Sumber Terbuka - Commute' }
  ]
}

const webDependencies = [
  { name: '@headlessui/react', license: 'MIT', url: 'https://github.com/tailwindlabs/headlessui' },
  { name: '@phosphor-icons/react', license: 'MIT', url: 'https://github.com/phosphor-icons/react' },
  { name: '@react-router/node', license: 'MIT', url: 'https://github.com/remix-run/react-router' },
  { name: '@react-router/serve', license: 'MIT', url: 'https://github.com/remix-run/react-router' },
  { name: '@tanstack/react-hotkeys', license: 'MIT', url: 'https://github.com/TanStack/hotkeys' },
  { name: 'clsx', license: 'MIT', url: 'https://github.com/lukeed/clsx' },
  { name: 'idb-keyval', license: 'Apache-2.0', url: 'https://github.com/jakearchibald/idb-keyval' },
  { name: 'isbot', license: 'Unlicense', url: 'https://github.com/omrilotan/isbot' },
  { name: 'react', license: 'MIT', url: 'https://github.com/facebook/react' },
  { name: 'react-dom', license: 'MIT', url: 'https://github.com/facebook/react' },
  { name: 'react-router', license: 'MIT', url: 'https://github.com/remix-run/react-router' },
  { name: 'swr', license: 'MIT', url: 'https://github.com/vercel/swr' },
  { name: 'twgl.js', license: 'MIT', url: 'https://github.com/greggman/twgl.js' }
]

const webDevDependencies = [
  { name: '@react-router/dev', license: 'MIT', url: 'https://github.com/remix-run/react-router' },
  { name: '@tailwindcss/vite', license: 'MIT', url: 'https://github.com/tailwindlabs/tailwindcss' },
  { name: '@types/node', license: 'MIT', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped' },
  { name: '@types/react', license: 'MIT', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped' },
  { name: '@types/react-dom', license: 'MIT', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped' },
  { name: 'tailwindcss', license: 'MIT', url: 'https://github.com/tailwindlabs/tailwindcss' },
  { name: 'typescript', license: 'Apache-2.0', url: 'https://github.com/microsoft/TypeScript' },
  { name: 'vite', license: 'MIT', url: 'https://github.com/vitejs/vite' },
  { name: 'vite-tsconfig-paths', license: 'MIT', url: 'https://github.com/aleclarson/vite-tsconfig-paths' }
]

const apiDependencies = [
  { name: 'hono', license: 'MIT', url: 'https://github.com/honojs/hono' },
  { name: 'kysely', license: 'MIT', url: 'https://github.com/kysely-org/kysely' },
  { name: 'kysely-d1', license: 'MIT', url: 'https://github.com/aidenwallis/kysely-d1' },
  { name: 'linkedom', license: 'ISC', url: 'https://github.com/WebReflection/linkedom' }
]

const apiDevDependencies = [
  { name: '@cloudflare/workers-types', license: 'Apache-2.0', url: 'https://github.com/cloudflare/workerd' },
  { name: '@types/node', license: 'MIT', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped' },
  { name: 'tsc-alias', license: 'MIT', url: 'https://github.com/justkey007/tsc-alias' },
  { name: 'tsx', license: 'MIT', url: 'https://github.com/esbuild-kit/tsx' },
  { name: 'wrangler', license: 'Apache-2.0', url: 'https://github.com/cloudflare/workers-sdk' }
]

const rootDevDependencies = [
  { name: '@eslint/js', license: 'MIT', url: 'https://github.com/eslint/eslint' },
  { name: '@stylistic/eslint-plugin', license: 'MIT', url: 'https://github.com/eslint-stylistic/eslint-stylistic' },
  { name: 'eslint', license: 'MIT', url: 'https://github.com/eslint/eslint' },
  { name: 'globals', license: 'MIT', url: 'https://github.com/sindresorhus/globals' },
  { name: 'typescript-eslint', license: 'MIT', url: 'https://github.com/typescript-eslint/typescript-eslint' }
]

export default function OSSAttributionsSettingsPage() {
  const handleBack = usePageClose('/settings/legal')
  return (
    <PageMain className="overflow-x-clip">
      <article className="bg-ground w-full min-h-screen pb-8">
        <BackTitlePage title="Atribusi Kode Sumber Terbuka" onBack={handleBack}>
          <div className="mt-8 px-8 text-sm wrap-break-word max-w-3xl mx-auto">
            <p>
              <b>Commute</b> menggunakan berbagai <i>library open-source</i> ajaib untuk membuat <b>Commute</b> menjadi sebuah Aplikasi yang nyata.
              Kami berterimakasih kepada <i>library-library</i> tersebut dan mengakui kerja keras para pengembang dan komunitasnya. <br /><br />
              Berikut ini adalah daftar <i>library</i> yang Kami gunakan untuk membuat <b>Commute</b> menjadi nyata:
            </p><br />
            <h2 className="font-mono text-base font-semibold">@commute/web</h2>
            <ul className="mt-4 flex flex-col gap-2">
              <li>Runtime Dependencies</li>
              {webDependencies.map(deps => (
                <li key={deps.url}>
                  <article>
                    <h1 className="font-mono font-semibold">{deps.name}</h1>
                    <h2>Lisensi: <span className="font-mono font-semibold">{deps.license}</span></h2>
                    <a href={deps.url} target="_blank" className="font-mono text-blue-800">{deps.url}</a>
                  </article>
                </li>
              ))}
              <li>Development Dependencies</li>
              {webDevDependencies.map(deps => (
                <li key={deps.url}>
                  <article>
                    <h1 className="font-mono font-semibold">{deps.name}</h1>
                    <h2>Lisensi: <span className="font-mono font-semibold">{deps.license}</span></h2>
                    <a href={deps.url} target="_blank" className="font-mono text-blue-800">{deps.url}</a>
                  </article>
                </li>
              ))}
            </ul><br />
            <h2 className="font-mono text-base font-semibold">@commute/api</h2>
            <ul className="mt-4 flex flex-col gap-2">
              <li>Runtime Dependencies</li>
              {apiDependencies.map(deps => (
                <li key={deps.url}>
                  <article>
                    <h1 className="font-mono font-semibold">{deps.name}</h1>
                    <h2>Lisensi: <span className="font-mono font-semibold">{deps.license}</span></h2>
                    <a href={deps.url} target="_blank" className="font-mono text-blue-800">{deps.url}</a>
                  </article>
                </li>
              ))}
              <li>Development Dependencies</li>
              {apiDevDependencies.map(deps => (
                <li key={deps.url}>
                  <article>
                    <h1 className="font-mono font-semibold">{deps.name}</h1>
                    <h2>Lisensi: <span className="font-mono font-semibold">{deps.license}</span></h2>
                    <a href={deps.url} target="_blank" className="font-mono text-blue-800">{deps.url}</a>
                  </article>
                </li>
              ))}
            </ul><br />
            <h2 className="font-mono text-base font-semibold">Root Dependencies</h2>
            <ul className="mt-4 flex flex-col gap-2">
              {rootDevDependencies.map(deps => (
                <li key={deps.url}>
                  <article>
                    <h1 className="font-mono font-semibold">{deps.name}</h1>
                    <h2>Lisensi: <span className="font-mono font-semibold">{deps.license}</span></h2>
                    <a href={deps.url} target="_blank" className="font-mono text-blue-800">{deps.url}</a>
                  </article>
                </li>
              ))}
            </ul>
          </div>
        </BackTitlePage>
      </article>
    </PageMain>
  )
}
