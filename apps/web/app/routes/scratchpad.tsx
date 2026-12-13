import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowCircleRightIcon, CaretRightIcon, GearIcon, MagnifyingGlassIcon, MapTrifoldIcon } from '@phosphor-icons/react'
import { getTintFromColor } from 'utils/colors'

const PINK = '#F55875'
type Place = { kind: 'station', name: string, cards: Array<[string, string, number]> } | { kind: 'route', from: string, to: string, color: string }
const PLACES: Place[] = [
  { kind: 'station', name: 'Manggarai', cards: [['Lin Bogor', '#EF4444', 220], ['Lin Cikarang', '#22B5EA', 300], ['Lin Soekarno-Hatta', '#27215E', 170]] },
  { kind: 'route', from: 'Cikarang', to: 'Sudirman', color: '#22B5EA' },
  { kind: 'station', name: 'Dukuh Atas BNI', cards: [['Lin Utara Selatan', '#CB2A4F', 200]] },
  { kind: 'station', name: 'Senayan', cards: [['Koridor 1', '#D7262D', 90], ['Koridor 6', '#2E9F49', 90], ['Koridor 9', '#3BA6A1', 90]] },
  { kind: 'route', from: 'Lebak Bulus', to: 'Bundaran HI', color: '#CB2A4F' }
]

function LineStub({ title, color, h }: { title: string, color: string, h: number }) {
  return (
    <div className="rounded-xl shadow-lg border-t-[16px] overflow-hidden" style={{ borderTopColor: color, backgroundColor: getTintFromColor(color, 0.065), height: h }}>
      <div className="px-4 py-3 font-bold border-b text-sm" style={{ borderColor: getTintFromColor(color, 0.3) }}>{title}</div>
    </div>
  )
}

function Heading({ place }: { place: Place }) {
  return (
    <div className="px-4 pt-5 pb-3 flex items-center gap-3">
      {place.kind === 'station'
        ? <span className="font-bold text-xl leading-6">{place.name}</span>
        : (
            <span className="flex flex-col font-bold text-xl leading-6">
              <span>{place.from}</span>
              <span className="flex items-center gap-1.5"><ArrowCircleRightIcon weight="fill" className="w-5 h-5" style={{ color: place.color }} />{place.to}</span>
            </span>
          )}
      <CaretRightIcon weight="bold" className="ml-auto w-4 h-4 text-slate-400" />
    </div>
  )
}

function Body({ place, grid = 'flex flex-col gap-4' }: { place: Place, grid?: string }) {
  if (place.kind === 'route') {
    return (
      <div className="rounded-2xl bg-stone-100 p-4 h-32">
        <p className="text-2xl font-bold text-emerald-700">13 mnt lagi</p>
        <p className="text-sm font-semibold text-slate-500">17.39 → 18.43 · 64 mnt</p>
      </div>
    )
  }
  return <div className={grid}>{place.cards.map(([t, c, h]) => <LineStub key={t} title={t} color={c} h={h} />)}</div>
}

// The rail cards, same shape as the phone's.
function RailCard({ Icon, title, sub, accent, wide }: { Icon: typeof GearIcon, title: string, sub: string, accent?: boolean, wide?: boolean }) {
  return (
    <div className={`relative overflow-hidden ${wide ? 'w-full' : 'w-42'} h-32 shrink-0 rounded-xl p-4 flex flex-col ${accent ? 'text-white' : 'bg-white ring-1 ring-rose-100'}`} style={accent ? { background: PINK } : undefined}>
      <b>{title}</b>
      <span>{sub}</span>
      <span className={`absolute -right-4 -bottom-4 w-20 h-20 rounded-full flex items-center justify-center ${accent ? 'bg-white/20' : 'bg-slate-100'}`}><Icon weight="bold" className={`w-9 h-9 -translate-x-1 -translate-y-1 ${accent ? 'text-white' : 'text-slate-700'}`} /></span>
    </div>
  )
}
const RAIL: Array<[typeof GearIcon, string, string, boolean]> = [[MagnifyingGlassIcon, 'Mau ke mana?', 'Cari stasiun & rute', true], [MapTrifoldIcon, 'Lihat', 'Peta Integrasi', false], [GearIcon, 'Pengaturan', 'Aplikasi', false]]

// Control: as now.
function Control() {
  return (
    <div className="max-w-3xl mx-auto pb-40">
      {PLACES.map((p, i) => <section key={i}><Heading place={p} /><Body place={p} grid="grid grid-cols-2 gap-4 items-start" /></section>)}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 w-3xl flex gap-3">{RAIL.map(([I, t, s, a]) => <RailCard key={t} Icon={I} title={t} sub={s} accent={a} />)}</div>
    </div>
  )
}

// A: the rail stands up as a sidebar; the feed becomes a masonry of places.
function A() {
  return (
    <div className="flex">
      <aside className="w-72 shrink-0 h-screen sticky top-0 p-6 flex flex-col gap-3">
        <img src="/img/logotype.svg" alt="" className="h-8 self-start mb-4" />
        {RAIL.map(([I, t, s, a]) => <RailCard key={t} Icon={I} title={t} sub={s} accent={a} wide />)}
      </aside>
      <main className="flex-1 p-6 columns-3 gap-6">
        {PLACES.map((p, i) => <section key={i} className="break-inside-avoid mb-6"><Heading place={p} /><Body place={p} /></section>)}
      </main>
    </div>
  )
}

// B: one column per saved place, side by side; the rail stays at the bottom.
function B() {
  return (
    <div className="pb-44">
      <main className="px-6 pt-4 flex gap-6 overflow-x-auto items-start">
        {PLACES.map((p, i) => <section key={i} className="w-90 shrink-0"><Heading place={p} /><Body place={p} /></section>)}
      </main>
      <div className="fixed bottom-4 inset-x-0 flex justify-center gap-3">{RAIL.map(([I, t, s, a]) => <RailCard key={t} Icon={I} title={t} sub={s} accent={a} />)}</div>
    </div>
  )
}

// C: a two-column feed with a sticky side panel holding the rail and a peek of the next departures.
function C() {
  return (
    <div className="max-w-6xl mx-auto px-6 flex gap-8">
      <main className="flex-1 min-w-0 pb-10 grid grid-cols-2 gap-x-6 items-start">
        {PLACES.map((p, i) => <section key={i}><Heading place={p} /><Body place={p} /></section>)}
      </main>
      <aside className="w-80 shrink-0 h-screen sticky top-0 py-6 flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><RailCard Icon={RAIL[0][0]} title={RAIL[0][1]} sub={RAIL[0][2]} accent wide /></div>
          {RAIL.slice(1).map(([I, t, s]) => <RailCard key={t} Icon={I} title={t} sub={s} wide />)}
        </div>
        <div className="mt-2 rounded-2xl bg-white ring-1 ring-black/5 p-4 text-sm text-slate-500">(Install banner, offline notice and other notes live here)</div>
      </aside>
    </div>
  )
}

const VARIANTS: Record<string, () => ReactNode> = { control: Control, a: A, b: B, c: C }

export default function Scratchpad() {
  const [params] = useSearchParams()
  const V = VARIANTS[params.get('v') ?? 'control'] ?? Control
  return <div className="bg-[#FFF8F8] min-h-screen"><V /></div>
}
