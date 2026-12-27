import type { OtwResult } from '@commute/schemas'
import type { StandardResponse } from '@schema/response'
import { useMemo } from 'react'
import useSWR from 'swr'
import { DEPARTURE_SLOT_MINUTES, quantiseToSlot, stepOf } from 'utils/departure-time'
import { FARE_SWR_CONFIG, tripApiUrl } from 'utils/fare-api'
import { LEAVE_NOW, readFareCriteria, type FareCriteria } from 'utils/fare-criteria'
import { fetcher, FetchError } from 'utils/fetcher'
import { resumeTimeOf } from '~/components/saved-route-card/upcoming'
import { useClock } from '~/hooks/clock'
import { nextAskAt, planToArrive, planToLeave } from './leave-plan'

type When = Pick<FareCriteria, 'fareTime' | 'timeMode'>

/** As the saved route card, so both share a request for now. */
const swrConfig = {
  ...FARE_SWR_CONFIG,
  dedupingInterval: 60 * 1000,
  focusThrottleInterval: 60 * 1000,
  revalidateOnFocus: true,
  refreshInterval: DEPARTURE_SLOT_MINUTES * 60 * 1000
}

const closedUntilOf = (error: unknown) => (error instanceof FetchError ? error.nextServiceAt : null)

export interface Commute {
  from: string
  to: string
  /** Minutes to the first station. */
  minutes: number
  /** Be at the last station by then. Null for no deadline. */
  arriveBy: number | null
  /** Don't leave before then. */
  leaveFrom: number | null
}

/**
 * When to leave for a commute: the last trip that makes `arriveBy`, or once that is missed, or
 * without one, the trip that arrives first. The minutes stay on the device; requests only carry
 * a time.
 */
export function useLeavePlan({ from, to, minutes, arriveBy, leaveFrom }: Commute) {
  const now = useClock()
  const ask = (when: When | null) => (when ? tripApiUrl(from, to, { ...readFareCriteria(), ...when }) : null)

  const arriveWhen: When | null = arriveBy !== null && arriveBy > now
    ? { fareTime: quantiseToSlot(new Date(arriveBy), stepOf('arrive')).toISOString(), timeMode: 'arrive' }
    : null
  const hasDeadline = arriveWhen !== null
  const arrive = useSWR<StandardResponse<OtwResult>>(ask(arriveWhen), fetcher, swrConfig)
  const arriveJourneys = arrive.data?.data?.journeys
  const arrivePlan = useMemo(
    () => (hasDeadline && arriveJourneys ? planToArrive(arriveJourneys, now, minutes) : null),
    [hasDeadline, arriveJourneys, now, minutes]
  )

  // No deadline, or no way to make it any more.
  const waiting = leaveFrom !== null && leaveFrom > now
  const start = waiting ? leaveFrom : now
  const reachAt = start + minutes * 60_000
  const leaveWhen: When | null = arrive.isLoading || arrivePlan
    ? null
    : waiting ? { fareTime: quantiseToSlot(new Date(reachAt)).toISOString(), timeMode: 'depart' } : LEAVE_NOW
  const leave = useSWR<StandardResponse<OtwResult>>(ask(leaveWhen), fetcher, swrConfig)
  const leaveJourneys = leave.data?.data?.journeys
  const leavePlan = useMemo(
    () => (leaveJourneys ? planToLeave(leaveJourneys, start, minutes) : null),
    [leaveJourneys, start, minutes]
  )

  // Nothing left: ask for the restart, or for when the rider gets there.
  const resumesAt = closedUntilOf(leave.error) ?? (leaveJourneys && !leavePlan ? resumeTimeOf(leaveJourneys) : null)
  const nextAt = leaveWhen && !leave.isLoading && !leavePlan
    ? nextAskAt({ answered: leaveJourneys !== undefined, resumesAt, reachAt })
    : null
  const nextWhen: When | null = nextAt ? { fareTime: nextAt, timeMode: 'depart' } : null
  const next = useSWR<StandardResponse<OtwResult>>(ask(nextWhen), fetcher, swrConfig)
  const nextJourneys = next.data?.data?.journeys
  const nextPlan = useMemo(
    () => (nextJourneys ? planToLeave(nextJourneys, start, minutes) : null),
    [nextJourneys, start, minutes]
  )

  const plan = arrivePlan ?? leavePlan ?? nextPlan
  return {
    now,
    plan,
    /** What the plan was asked with, to open Temukan on the same answer. */
    when: arrivePlan ? arriveWhen : leavePlan ? leaveWhen : nextWhen,
    /** The last trip that makes the deadline has gone. False when asking failed, since nobody knows. */
    missed: arriveBy !== null && !arrivePlan && (!hasDeadline || arriveJourneys !== undefined),
    /** And this one gets there after it. */
    late: arriveBy !== null && plan?.arrivalAt !== undefined && Date.parse(plan.arrivalAt) > arriveBy,
    resumesAt: arrivePlan || leavePlan ? null : closedUntilOf(next.error) ?? resumesAt,
    answered: [arrive, leave, next].some(({ data }) => data !== undefined),
    isLoading: !plan && (arrive.isLoading || leave.isLoading || next.isLoading),
    retry: () => { void Promise.all([arrive.mutate(), leave.mutate(), next.mutate()]) }
  }
}
