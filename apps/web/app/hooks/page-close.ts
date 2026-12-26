import { useCallback } from 'react'
import { useNavigate } from 'react-router'

/**
 * Go back within this visit, else to `fallback`. Replace, never push, or two pages lead to each
 * other forever.
 */
export function usePageClose(fallback: string): () => void {
  const navigate = useNavigate()
  return useCallback(() => {
    // 0 is where the visit started.
    if ((window.history.state?.idx ?? 0) > 0) history.back()
    else navigate(fallback, { replace: true })
  }, [navigate, fallback])
}
