import { useState, useEffect, useCallback } from 'react'
import { get, keys as getAllKeys, clear } from 'idb-keyval'
import { useMemo } from 'react'
import { TrashIcon } from '@phosphor-icons/react'
import { clearRecentRoutes, clearRecents, readRecentRoutes, readRecents } from 'utils/recents'
import { clearCommutePlaces, NO_PLACES, useCommutePlaces } from 'utils/commute-places'
import { cacheStore } from '~/lib/idb-cache-provider'
import BackTitlePage from '~/components/back-title-page'
import PageMain from '../../components/page-main'
import { usePageClose } from '~/hooks/page-close'

export function meta() {
  return [
    { title: 'Atur Data - Commute' }
  ]
}

interface DataEntryItemProps {
  title: string
  subtitle: string
  onClearButtonClick: () => void
  showClearButton?: boolean
}

function DataEntryItem({ title, subtitle, onClearButtonClick, showClearButton = true }: DataEntryItemProps) {
  const handleClearButtonClick = useCallback(() => {
    onClearButtonClick()
  }, [onClearButtonClick])

  return (
    <li className="pl-4 pr-2 py-3 flex items-center gap-3 min-h-16">
      <div className="flex-1 min-w-0 flex flex-col">
        <span className="font-semibold text-base leading-5">{title}</span>
        <span className="text-xs font-semibold text-slate-600">{subtitle}</span>
      </div>
      {showClearButton && (
        <button
          type="button"
          onClick={handleClearButtonClick}
          aria-label={`Hapus ${title}`}
          className="w-9 h-9 shrink-0 flex items-center justify-center cursor-pointer"
        >
          <TrashIcon weight="fill" className="w-5 h-5 text-red-500" />
        </button>
      )}
    </li>
  )
}

async function getSWRCacheSize() {
  const store = cacheStore()
  const keys = await getAllKeys(store)
  const entries = await Promise.all(keys.map(key => get(key, store)))

  const encoder = new TextEncoder()
  let sizeBytes = 0
  for (const data of entries) {
    sizeBytes += encoder.encode(JSON.stringify(data.data)).length
  }

  return sizeBytes / 1024
}

async function clearSWRCache() {
  const store = cacheStore()
  await clear(store)
}

export default function ManageDataSettingsPage() {
  const handleBack = usePageClose('/settings')
  const [recentlySearchedCount, setRecentlySearchedCount] = useState(0)
  const [savedStationsCount, setSavedStationsCount] = useState(0)
  const hasPlaces = useCommutePlaces() !== NO_PLACES
  const [cacheSize, setCacheSize] = useState(0)
  const [isCacheSizeLoading, setIsCacheSizeLoading] = useState(true)

  useEffect(() => {
    const savedStationsRaw = localStorage.getItem('saved-stations')

    setRecentlySearchedCount(readRecents().length + readRecentRoutes().length)

    if (savedStationsRaw) {
      try {
        const parsedSavedStations: string[] = JSON.parse(savedStationsRaw)
        if (parsedSavedStations.length) {
          setSavedStationsCount(parsedSavedStations.length)
        }
      } catch {
        localStorage.setItem('saved-stations', JSON.stringify([]))
      }
    }

    loadCacheSize()
  }, [
    setRecentlySearchedCount,
    setSavedStationsCount
  ])

  const loadCacheSize = async () => {
    const size = await getSWRCacheSize()
    setIsCacheSizeLoading(false)
    setCacheSize(size)
  }

  const cacheSizeSubtitle = useMemo(() => {
    if (isCacheSizeLoading) return 'Memuat...'
    return `${cacheSize.toFixed(2)} KB`
  }, [cacheSize, isCacheSizeLoading])

  const handleClearRecentlySearched = useCallback(() => {
    clearRecents()
    clearRecentRoutes()
    setRecentlySearchedCount(0)
  }, [setRecentlySearchedCount])

  const handleClearSavedStation = useCallback(() => {
    const confirmed = confirm('Yakin mau hapus semua stasiun dan rute disimpan?')
    if (confirmed) {
      localStorage.setItem('saved-stations', JSON.stringify([]))
      setSavedStationsCount(0)
    }
  }, [setSavedStationsCount])

  const handleClearCache = useCallback(async () => {
    const confirmed = confirm('Yakin mau hapus cache? Loading berikutnya bakal sedikit lebih lambat')
    if (confirmed) {
      setIsCacheSizeLoading(true)
      await clearSWRCache()
      setIsCacheSizeLoading(false)
      setCacheSize(0)
    }
  }, [setCacheSize])

  return (
    <PageMain className="bg-ground w-full min-h-screen pb-8">
      <BackTitlePage title="Atur Data" onBack={handleBack}>
        <div className="max-w-3xl mx-auto">
          <ul className="mx-4 rounded-2xl bg-stone-100 divide-y divide-gap overflow-hidden">
            <DataEntryItem
              title="Riwayat Pencarian"
              subtitle={recentlySearchedCount > 0 ? `${recentlySearchedCount} item` : 'Riwayat pencarian kosong'}
              onClearButtonClick={handleClearRecentlySearched}
              showClearButton={recentlySearchedCount > 0}
            />
            <DataEntryItem
              title="Disimpan"
              subtitle={savedStationsCount > 0 ? `${savedStationsCount} item` : 'Tidak ada stasiun atau rute disimpan'}
              onClearButtonClick={handleClearSavedStation}
              showClearButton={savedStationsCount > 0}
            />
            <DataEntryItem
              title="Rumah & Tujuan"
              subtitle={hasPlaces ? 'Cuma ada di perangkat ini' : 'Belum diisi'}
              onClearButtonClick={() => {
                if (confirm('Yakin mau hapus rumah dan tujuan kamu?')) clearCommutePlaces()
              }}
              showClearButton={hasPlaces}
            />
            <DataEntryItem
              title="Cache"
              subtitle={cacheSizeSubtitle}
              onClearButtonClick={handleClearCache}
              showClearButton={cacheSize > 0}
            />
          </ul>
        </div>
      </BackTitlePage>
    </PageMain>
  )
}
