/** Seconds a signed request stays valid, against replays. */
const MAX_AGE_SECONDS = 300

function fromHex(hex: string | undefined, bytes: number): Uint8Array<ArrayBuffer> | null {
  if (!hex || hex.length !== bytes * 2 || !/^[0-9a-f]+$/i.test(hex)) return null
  return Uint8Array.from({ length: bytes }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
}

interface SignedRequest {
  publicKey: string
  signature: string | undefined
  timestamp: string | undefined
  /** Exactly as received; parsing first would change it. */
  body: string
}

/** Check that Discord sent this request. `now` is in Unix seconds. */
export async function isFromDiscord({ publicKey, signature, timestamp, body }: SignedRequest, now: number): Promise<boolean> {
  const key = fromHex(publicKey, 32)
  const signatureBytes = fromHex(signature, 64)
  if (!key || !signatureBytes || !timestamp || !/^\d{1,12}$/.test(timestamp)) return false
  if (Math.abs(now - Number(timestamp)) > MAX_AGE_SECONDS) return false

  try {
    const imported = await crypto.subtle.importKey('raw', key, { name: 'Ed25519' }, false, ['verify'])
    return await crypto.subtle.verify({ name: 'Ed25519' }, imported, signatureBytes, new TextEncoder().encode(timestamp + body))
  } catch {
    return false
  }
}
