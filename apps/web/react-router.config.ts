import type { Config } from '@react-router/dev/config'
import { IS_LITE_BUILD } from './scripts/lite-flag'

export default {
  // No server rendering.
  ssr: false,
  // Not in lite, which links to none of these.
  prerender: IS_LITE_BUILD
    ? []
    : [
        '/settings/legal',
        '/settings/legal/privacy-policy',
        '/settings/legal/terms-conditions',
        '/settings/legal/data-attributions',
        '/settings/legal/oss-attributions',
        '/settings/legal/creative-assets-attributions',
        '/settings/about',
        '/settings/support'
      ]
} satisfies Config
