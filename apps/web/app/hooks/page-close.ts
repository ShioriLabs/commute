import { useCallback } from 'react'
import { useNavigate } from 'react-router'

/*
 * A page's X or back chevron: back to where the rider came from in this visit, else
 * to `fallback`, replacing this entry. Replacing matters: a pushed fallback
 * (timetable → station) would make the station's own X go back to the
 * timetable, round and round.
 */
export function usePageClose(fallback: string): () => void {
  const navigate = useNavigate()
  return useCallback(() => {
    // React Router's position in this visit's history; 0 is the entry the visit started on.
    if ((window.history.state?.idx ?? 0) > 0) history.back()
    else navigate(fallback, { replace: true })
  }, [navigate, fallback])
}
