import { describe, expect, it } from 'vitest'
import { reportIssueUrl } from './report-issue'

describe('reportIssueUrl', () => {
  it('opens the form bare without a page', () => {
    expect(reportIssueUrl()).toBe('https://tally.so/r/68BvJe')
    expect(reportIssueUrl(null)).toBe('https://tally.so/r/68BvJe')
  })

  // The same values as Android's ReportIssueLinkTest: both feed one form.
  it('sends a page as one value, its own query and all', () => {
    expect(reportIssueUrl('/stations/KCI/MRI'))
      .toBe('https://tally.so/r/68BvJe?halaman=https%3A%2F%2Fcommute.shiorilabs.id%2Fstations%2FKCI%2FMRI')
    expect(reportIssueUrl('/fare?from=KCI-SUD&to=KCI-MRI'))
      .toBe('https://tally.so/r/68BvJe?halaman=https%3A%2F%2Fcommute.shiorilabs.id%2Ffare%3Ffrom%3DKCI-SUD%26to%3DKCI-MRI')
  })

  it('sends a plain name as it is', () => {
    expect(reportIssueUrl('Tema')).toBe('https://tally.so/r/68BvJe?halaman=Tema')
  })
})
