import { HUB_KIND_LABEL } from '@commute/constants'
import type { Hub } from '@commute/schemas'
import { CaretRightIcon } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { splitSponsor } from 'utils/labels'
import { lineInk } from 'utils/oklch'
import DensityBadge from '~/components/density-badge'
import HubContent from '~/components/hub-content'
import { HubMemberSummary, HubPlaceTitle, type HubSelection } from '~/components/hub-switcher'
import { PageTitleSkeleton } from '~/components/skeletons'
import { useStationData, useStationDensity } from '~/components/station-content'
import { PaneActions, StationBoard, StationDetails, StationInfo } from '~/components/station-panes'
import TwoPanes from '~/components/two-panes'
import type { HubMember } from '~/utils/hub-members'
import { isPlaceHub } from '~/utils/hub-members'

interface Props {
  tints: readonly string[]
  onClose: () => void
}

/*
 * The hub page on desktop. A place hub is a station page whose title switches
 * operator and side; a complex of different stations lists them in the panel,
 * with the picked one beside it.
 */
export default function HubPanes({ hub, selection, ...frame }: Props & { hub: Hub | null, selection: HubSelection | null }) {
  if (!hub || !selection) return <TwoPanes {...frame} closeLabel="Tutup halaman hub" label="Info hub" panel={<PageTitleSkeleton lines={1} />}>{null}</TwoPanes>
  return isPlaceHub(hub.kind)
    ? <PlacePanes {...frame} hub={hub} selection={selection} />
    : <ComplexPanes {...frame} hub={hub} selection={selection} />
}

function PlacePanes({ hub, selection, ...frame }: Props & { hub: Hub, selection: HubSelection }) {
  const { operator, code, id } = selection.member
  const data = useStationData(operator, code)
  const density = useStationDensity(operator, code)
  return (
    <TwoPanes
      {...frame}
      closeLabel="Tutup halaman hub"
      label="Info hub"
      lead={<HubPlaceTitle hub={hub} selection={selection} />}
      panel={(
        <>
          <div className="flex flex-col gap-2 pb-5">
            <HubMemberSummary selection={selection} />
            <DensityBadge range={density} variant="header" />
          </div>
          <StationInfo key={id} operator={operator} code={code} data={data} />
        </>
      )}
    >
      <StationBoard key={id} operator={operator} code={code} data={data} />
    </TwoPanes>
  )
}

function ComplexPanes({ hub, selection, ...frame }: Props & { hub: Hub, selection: HubSelection }) {
  // The list stays in reach far down a station's details; the next one starts from its top.
  const pick = (id: string) => {
    if (id !== selection.member.id) selection.selectMember(id)
    window.scrollTo(0, 0)
  }
  return (
    <TwoPanes
      {...frame}
      closeLabel="Tutup halaman hub"
      label="Stasiun di hub ini"
      panel={(
        <>
          <div className="flex flex-col gap-2 pb-5">
            <h1 className="font-bold text-3xl leading-tight" style={{ color: lineInk(frame.tints) ?? undefined }}>{hub.name}</h1>
            <span className="text-sm font-semibold text-slate-600">{HUB_KIND_LABEL[hub.kind]}</span>
          </div>
          <HubContent hub={hub} selectedId={selection.member.id} onSelect={pick} />
        </>
      )}
    >
      <MemberStation key={selection.member.id} member={selection.member} />
    </TwoPanes>
  )
}

// The whole station in one scroll. Headed like home's saved stations: the name opens its own page.
function MemberStation({ member }: { member: HubMember }) {
  const { operator, code } = member
  const data = useStationData(operator, code)
  const density = useStationDensity(operator, code)
  const { name, sponsor } = splitSponsor(member.name)
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-4 items-center">
        <div className="px-4 min-h-12 flex flex-col justify-center gap-0.5">
          <h2 className="font-bold text-xl leading-6">
            <Link to={`/stations/${operator}/${code}`} className="flex items-center gap-2">
              <span className="min-w-0">
                {name}
                {sponsor && (
                  <>
                    {' '}
                    <span className="block text-sm font-semibold text-slate-600">{sponsor}</span>
                  </>
                )}
              </span>
              <CaretRightIcon weight="bold" className="w-4 h-4 text-slate-600 shrink-0" />
            </Link>
          </h2>
          <DensityBadge range={density} variant="header" />
        </div>
        <PaneActions operator={operator} code={code} data={data} />
      </div>
      <StationBoard operator={operator} code={code} data={data} />
      <StationDetails data={data} />
    </>
  )
}
