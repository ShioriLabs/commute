import logo from '../assets/bunmo.svg'
import icon from '../assets/icon/192.png'

/** Covers the editor where its panels don't fit, such as on phones. */
export default function SmallScreen() {
  return (
    <div className="fixed inset-0 z-40 hidden place-content-center justify-items-center gap-6 overflow-y-auto bg-[#f8feee] p-8 text-center cramped:grid">
      <img src={logo} alt="" width={250} height={66} className="h-10 w-auto" />
      <img src={icon} alt="" width={96} height={96} className="size-24 [image-rendering:pixelated]" />
      <div className="grid gap-1.5">
        <h1 className="text-xl font-extrabold">bunmo! needs a bigger screen</h1>
        <p className="text-sm text-balance text-slate-600">Open it on a computer, or make this window bigger</p>
      </div>
    </div>
  )
}
