/**
 * The lite flag for the configs that run in Node. App code uses app/lib/build-mode.ts; keep both in
 * step. From `process.env` only, never a .env file.
 */
export const IS_LITE_BUILD = process.env.VITE_LITE === '1'

/**
 * What serves the lite build: Apache needs .htaccess, Pages needs _headers and wrangler.json. Only
 * with IS_LITE_BUILD.
 */
export const LITE_HOST: 'apache' | 'pages' = process.env.LITE_HOST === 'pages' ? 'pages' : 'apache'
