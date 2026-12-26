/**
 * True in the lite build, FDTJ's map and fare page. Always read this, never
 * `import.meta.env.VITE_LITE`, where '0' is truthy.
 */
export const IS_LITE: boolean = import.meta.env.VITE_LITE === '1'

/**
 * 'apache' for the zip, 'pages' for Cloudflare. Only with IS_LITE. Keep in step with
 * scripts/lite-flag.ts.
 */
export const LITE_HOST: 'apache' | 'pages' = import.meta.env.VITE_LITE_HOST === 'pages' ? 'pages' : 'apache'

/** Where links leaving the lite build go. See app/lib/exit-links.ts. */
export const FULL_APP_ORIGIN = 'https://commute.shiorilabs.id'

// Lite keeps Commute's name. Keep in step with LITE_BRANDING in scripts/build-lite.ts.

/** For the OG and Twitter tags. */
export const SITE_ORIGIN = IS_LITE
  ? 'https://maps.transportforjakarta.or.id'
  : 'https://commute.shiorilabs.id'

/** The same in both builds. */
export const SITE_TITLE = 'Commute'

export const SITE_DESCRIPTION = 'Aplikasi Jadwal Kereta Buat Anak Jakarta'

/** The same in both builds. */
export const OG_IMAGE_URL = `${SITE_ORIGIN}/img/og-image.png`
