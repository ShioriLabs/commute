import type { Route } from './+types/hub'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useNavigationType, useSearchParams } from 'react-router'
import { HUB_KIND_LABEL } from '@commute/constants'
import HubContent, { HubContentSkeleton, HubPlaceContent, useHub } from '~/components/hub-content'
import { HubMemberSummary, HubPlaceTitle, useHubSelection } from '~/components/hub-switcher'
import { isPlaceHub, type HubMember } from '~/utils/hub-members'
import PageHeader, { PAGE_BAR_PX } from '~/components/page-header'
import { useLines } from '~/hooks/use-lines'
import { sortLineKeysForDisplay } from '~/utils/lines'
import { hubPageDescription, hubPageTitle } from '~/lib/page-titles'

// A route-param title rather than a "loading" placeholder: the SPA shell's
// crawler-rewritten title is replaced on hydration, and the real name only
// arrives after an API fetch, so a placeholder here is what Google indexes
// whenever its render snapshot wins that race.
// The description needs the API data, so the page renders its own <meta>
// (React 19 hoists it into <head>) instead of meta() returning one. The
// middleware's crawler description is replaced on hydration, so without this
// Google indexed the generic site description. See station.tsx.
export function meta({ params }: Route.MetaArgs) {
  return [
    { title: `${params.slug} - Commute` },
    { name: 'theme-color', content: '#FFFFFF' }
  ]
}

export default function HubPage({ params }: Route.ComponentProps) {
  const { hub, isLoading } = useHub(params.slug)
  const navigationType = useNavigationType()
  const navigate = useNavigate()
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
  const selection = useHubSelection(place, initialMemberId, handleSelectionChange)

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

  const handleBackButton = useCallback(() => {
    if (navigationType === 'POP') {
      navigate('/')
    } else {
      history.back()
    }
  }, [navigationType, navigate])

  return (
    <div className="bg-white w-full min-h-screen" style={{ '--station-sticky-top': `${PAGE_BAR_PX}px` } as React.CSSProperties}>
      {hub?.name && <meta name="description" content={hubPageDescription(hub.name, hub.kind, hub.members.map(m => m.name).filter(Boolean).join(', '))} />}
      <PageHeader
        tints={tints}
        isLoading={isLoading || !hub}
        title={hub?.name ?? null}
        titleSlot={hub && selection ? <HubPlaceTitle hub={hub} selection={selection} /> : undefined}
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
    </div>
  )
}
