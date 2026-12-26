import { useSearchParams } from 'react-router'

/** `?embed=true`, for FDTJ's iframe. Use vh there; dvh goes stale when their tab is shown. See fare.tsx. */
export function useIsEmbed(): boolean {
  const [searchParams] = useSearchParams()
  return searchParams.get('embed') === 'true'
}
