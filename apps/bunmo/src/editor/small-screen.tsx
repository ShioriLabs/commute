import { useState } from 'react'
import logo from '../assets/bunmo.svg'
import icon from '../assets/icon/192.png'

const canShare = typeof navigator.share === 'function'

/** Gets the link from a phone to a computer. In-app browsers often can't share, so they copy it. */
function SendLink() {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.origin)
      setResult('copied')
    } catch {
      setResult('failed')
    }
  }

  const send = async () => {
    if (!canShare) return copy()
    try {
      await navigator.share({ title: 'bunmo!', url: location.origin })
    } catch (error) {
      // Closing the share sheet isn't a failure.
      if ((error as Error).name !== 'AbortError') await copy()
    }
  }

  return (
    <div className="hidden justify-items-center gap-3 pointer-coarse:grid">
      <button type="button" onClick={send} className="rounded-xl bg-brand px-5 py-3 text-sm font-bold text-slate-900">
        {canShare ? 'Send to My Computer' : 'Copy Link'}
      </button>
      <p role="status" className="min-h-5 text-sm text-slate-600">
        {result === 'copied' && 'Link copied, now send it to yourself'}
        {result === 'failed' && (
          <>
            Couldn’t copy it, but the address is
            {' '}
            <b className="select-all">{location.host}</b>
          </>
        )}
      </p>
    </div>
  )
}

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
      <SendLink />
    </div>
  )
}
