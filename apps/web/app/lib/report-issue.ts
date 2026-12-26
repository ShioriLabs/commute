import { FULL_APP_ORIGIN } from './build-mode'

/** The Tally form, shared with Android. */
const REPORT_ISSUE_FORM_URL = 'https://tally.so/r/68BvJe'

/** The form with `halaman` filled in: a page's link on the full app. */
export function reportIssueUrl(page?: string | null): string {
  if (!page) return REPORT_ISSUE_FORM_URL
  const value = page.startsWith('/') ? new URL(page, FULL_APP_ORIGIN).href : page
  return `${REPORT_ISSUE_FORM_URL}?halaman=${encodeURIComponent(value)}`
}
