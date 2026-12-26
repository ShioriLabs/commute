/// <reference types="vite/client" />

/** Typed, or these are `any` and mistakes slip through. */
interface ImportMetaEnv {
  /** Without a trailing slash. See .env.example. */
  readonly VITE_API_BASE_URL: string
  /** '1' in the lite build only. Read it only in app/lib/build-mode.ts. */
  readonly VITE_LITE?: string
  /** 'pages' on Cloudflare Pages. Read it only in app/lib/build-mode.ts. */
  readonly VITE_LITE_HOST?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
