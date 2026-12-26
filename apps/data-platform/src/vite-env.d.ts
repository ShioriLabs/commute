/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The API's base URL. http://localhost:3000 in dev. */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
