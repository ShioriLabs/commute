import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import { useEffect } from 'react'
import SheetButton from './sheet-button'
import SearchSheet from '../search-sheet'
import { prefetchSearchables } from '~/hooks/use-searchables'

interface Props {
  className?: string
}

export default function SearchStationsButton({ className }: Props) {
  // Warm the search index when idle. Do it here; the sheet mounts only on the tap.
  useEffect(() => {
    if (typeof requestIdleCallback !== 'function') {
      const timer = setTimeout(prefetchSearchables, 2000)
      return () => clearTimeout(timer)
    }
    const idle = requestIdleCallback(prefetchSearchables)
    return () => cancelIdleCallback(idle)
  }, [])

  return (
    <SheetButton
      url="/search"
      title="Mau ke mana?"
      subtitle={(
        <>
          Cari stasiun
          <br />
          & rute
        </>
      )}
      icon={<MagnifyingGlassIcon weight="bold" className="w-12 h-12 text-white" />}
      className={className}
      accent
    >
      <SearchSheet />
    </SheetButton>
  )
}
