import { FULL_APP_ORIGIN } from './build-mode'

// The Tally form Android's "Laporkan masalah" opens too.
const REPORT_ISSUE_FORM_URL = 'https://tally.so/r/68BvJe'

/**
 * The feedback form, its hidden `halaman` field set to what the report is about:
 * a page's path becomes its link on the full app, as Android sends it.
 */
export function reportIssueUrl(page?: string | null): string {
  if (!page) return REPORT_ISSUE_FORM_URL
  const value = page.startsWith('/') ? new URL(page, FULL_APP_ORIGIN).href : page
  return `${REPORT_ISSUE_FORM_URL}?halaman=${encodeURIComponent(value)}`
}
