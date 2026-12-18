import { redirect } from 'react-router'

// The old closed-test page's URL; the service worker can still serve the shell
// for it, where public/_redirects never gets a say.
export function clientLoader() {
  return redirect('/settings/android-prereg', { status: 301 })
}

export default function LegacyAndroidClosedTest() {
  return null
}
