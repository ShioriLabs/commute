import type { Route } from './+types/hub'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { HUB_KIND_LABEL } from '@commute/constants'
import HubContent, { HubPlaceContent, useHub } from '~/components/hub-content'
import { HubContentSkeleton } from '~/components/skeletons'
import { HubCompactExtra, HubMemberSummary, HubPlaceTitle, useHubSelection } from '~/components/hub-switcher'
import { isPlaceHub, type HubMember } from '~/utils/hub-members'
import PageHeader, { PAGE_BAR_PX } from '~/components/page-header'
import { useLines } from '~/hooks/use-lines'
import { sortLineKeysForDisplay } from '~/utils/lines'
import { hubPageDescription, hubPageTitle } from '~/lib/page-titles'
import HubPanes from '~/components/hub-panes'
import { useIsDesktop } from '~/hooks/is-desktop'
import { servedTitleOr } from '~/lib/boot-title'
import { usePageClose } from '~/hooks/page-close'

// A route-param title rather than a "loading" placeholder: the SPA shell's
// crawler-rewritten title is replaced on hydration, and the real name only
// arrives after an API fetch, so a placeholder here is what Google indexes
// whenever its render snapshot wins that race.
// The description needs the API data, so the page renders its own <meta>
// (React 19 hoists it into <head>) instead of meta() returning one. The
// middleware's crawler description is replaced on hydration, so without this
// Google indexed the generic site description. See station.tsx.
export function meta({ params, location }: Route.MetaArgs) {
  return [
    { title: servedTitleOr(location.pathname, `${params.slug} - Commute`) }
  ]
}

export default function HubPage({ params }: Route.ComponentProps) {
  const { hub, isLoading } = useHub(params.slug)
  const [searchParams, setSearchParams] = useSearchParams()

  /*
   * `?m=` names the member a shared link or a search result opens on, e.g. the
   * Arah side that was tapped. It follows the selection with `replace`, so the
   * address bar is always shareable without every tile tap becoming a history
   * entry. `/hubs/<slug>` alone stays the canonical page.
   */
  const handleSelectionChange = useCallback((member: HubMember) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('m', member.id)
      return next
    }, { replace: true, preventScrollReset: true })
  }, [setSearchParams])
  const place = hub && isPlaceHub(hub.kind) ? hub : null
  // Read once: after that the selection owns it, and feeding every `?m=` write
  // back in would restart the selection on each tap. An id from another hub
  // simply falls back to the first member.
  const [initialMemberId] = useState(() => searchParams.get('m'))
  const isDesktop = useIsDesktop()
  // Desktop picks a station in a complex too, to show its board beside the list.
  const picked = useHubSelection(isDesktop ? hub : place, initialMemberId, handleSelectionChange)
  const selection = place ? picked : null

  // Same as the map's hub sheet: the shown side's lines, else every member's.
  const { lines: resolveLines } = useLines()
  const tints = useMemo(() => {
    const members = selection ? [selection.member] : hub?.members ?? []
    return members.flatMap(member =>
      resolveLines(sortLineKeysForDisplay(member.lines, member.operator)).map(line => line.colorCode))
  }, [selection, hub, resolveLines])

  useEffect(() => {
    if (hub?.name) document.title = hubPageTitle(hub.name, hub.kind)
  }, [hub?.name, hub?.kind])

  const handleBackButton = usePageClose('/')

  const description = hub?.name && <meta name="description" content={hubPageDescription(hub.name, hub.kind, hub.members.map(m => m.name).filter(Boolean).join(', '))} />

  if (isDesktop) {
    return (
      <main className="bg-ground w-full min-h-screen">
        {description}
        <HubPanes hub={hub} selection={picked} tints={tints} onClose={handleBackButton} />
      </main>
    )
  }

  return (
    <main className="bg-ground w-full min-h-screen" style={{ '--station-sticky-top': `${PAGE_BAR_PX}px` } as React.CSSProperties}>
      {description}
      <PageHeader
        tints={tints}
        isLoading={isLoading || !hub}
        skeleton={{ lines: 1 }}
        title={hub?.name ?? null}
        titleSlot={hub && selection ? <HubPlaceTitle hub={hub} selection={selection} /> : undefined}
        compactExtra={<HubCompactExtra hub={hub} selection={selection} />}
        onClose={handleBackButton}
        closeLabel="Tutup halaman hub"
      >
        {hub && !selection && <span className="text-sm font-semibold text-slate-600">{HUB_KIND_LABEL[hub.kind]}</span>}
        {selection && <HubMemberSummary selection={selection} />}
      </PageHeader>
      {/* The live board is noise as a search snippet ("22.0522.2222.52"), so
          Google is pointed at the meta description instead. */}
      <div data-nosnippet>
        {!hub
          ? <HubContentSkeleton />
          : selection
            ? <HubPlaceContent selection={selection} />
            : <HubContent hub={hub} />}
      </div>
    </main>
  )
}
