import { redirect } from 'react-router'

/** The old test page. Needed here, since the service worker skips public/_redirects. */
export function clientLoader() {
  return redirect('/settings/android-prereg', { status: 301 })
}

export default function LegacyAndroidClosedTest() {
  return null
}
