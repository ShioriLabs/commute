import { useRef } from 'react'
import { XIcon } from '@phosphor-icons/react'
import logo from '../assets/bunmo.svg'
import icon from '../assets/icon/192.png'
import { FLOATING, SMALL } from './ui'

function Credit({ title, children }: { title: string, children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-sm font-bold text-slate-800">{title}</dt>
      <dd className="text-sm leading-relaxed text-slate-600">{children}</dd>
    </div>
  )
}

function Away({ href, children }: { href: string, children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="font-semibold text-deep underline underline-offset-2">{children}</a>
}

/** The logo, which opens the credits. */
export default function About() {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = () => dialog.current!.close()
  return (
    <>
      <button type="button" title="About bunmo!" aria-label="About bunmo!" aria-haspopup="dialog" onClick={() => dialog.current!.showModal()} className={`${FLOATING} flex items-center px-4 transition-[scale] duration-150 ease-ios-spring active:scale-[0.97]`}>
        <img src={logo} alt="" width={250} height={66} className="h-7 w-auto" />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="about-title"
        // The padding is inside, so only the backdrop hits the dialog itself.
        onClick={e => e.target === dialog.current && close()}
        className="m-auto max-h-[calc(100dvh-3rem)] w-md max-w-[calc(100vw-3rem)] overflow-y-auto rounded-3xl bg-white text-slate-900 shadow-lg backdrop:bg-slate-900/30"
      >
        <div className="grid gap-5 p-6">
          <div className="flex items-center gap-4">
            <img src={icon} alt="" width={64} height={64} className="size-16 [image-rendering:pixelated]" />
            <div className="flex-1">
              <h2 id="about-title" className="text-xl font-extrabold">bunmo!</h2>
              <p className="text-sm text-slate-600">Make transit maps anywhere</p>
              <p lang="ja" className="mt-1 text-xs font-bold text-deep">いつでも、どこまでも、bunmo!</p>
            </div>
            <button type="button" title="Close" aria-label="Close" onClick={close} className={`${SMALL} self-start`}><XIcon weight="bold" size={16} /></button>
          </div>
          <dl className="grid gap-4">
            <Credit title="Map style">
              {'Based on the Jakarta integration map by '}
              <Away href="https://transportforjakarta.or.id">FDTJ</Away>
              , © 2026-12 (AYS, AP, F(A), FHW, HFS, MAD, MD, MIS, RG)
            </Credit>
            <Credit title="Line badges and typeface">
              {'Based on Jakarta’s wayfinding guidebook, adopted by '}
              <Away href="https://jdih.jakarta.go.id/dokumenPeraturanDirectory/0031/2022KEPGUB003131.pdf">Kepgub DKI Jakarta 31/2022</Away>
            </Credit>
            <Credit title="Fonts and icons">
              {'PT Sans © ParaType and Plus Jakarta Sans, both under the '}
              <Away href="https://openfontlicense.org">SIL Open Font License</Away>
              {', and '}
              <Away href="https://phosphoricons.com">Phosphor</Away>
              {' icons under MIT'}
            </Credit>
            <Credit title="Example maps">
              {'BART’s stops, services and colours come from '}
              <Away href="https://www.bart.gov/schedules/developers/gtfs">BART’s timetable feed</Away>
              {', and the Galactic Railroad from '}
              <Away href="https://www.aozora.gr.jp/cards/000081/files/456_15050.html">Kenji Miyazawa’s novel</Away>
            </Credit>
          </dl>
          <div className="grid gap-2 rounded-xl bg-stone-100/80 px-3.5 py-3 text-xs leading-relaxed text-slate-600">
            <p>bunmo! is unofficial, and none of the organisations above or on the example maps made or endorsed it</p>
            <p>We use Cloudflare Web Analytics to count visits anonymously</p>
          </div>
        </div>
      </dialog>
    </>
  )
}
