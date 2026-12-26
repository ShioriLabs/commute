import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fetcher, FetchError, STALL_LIMITS_MS, StalledError } from './fetcher'

// A real server, so aborts are real. Short limits, restored after.
const REAL_LIMITS = [...STALL_LIMITS_MS]
let server: Server
let hits = 0
let answer: (res: ServerResponse, hit: number) => void

const ok = (res: ServerResponse) => res.end('{"status":200}')
const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/`

beforeEach(async () => {
  STALL_LIMITS_MS.splice(0, 2, 150, 600)
  hits = 0
  server = createServer((_, res) => answer(res, ++hits))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
})

afterEach(async () => {
  STALL_LIMITS_MS.splice(0, 2, ...REAL_LIMITS)
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
})

describe('fetcher', () => {
  it('asks once when the answer comes', async () => {
    answer = ok
    await expect(fetcher(url())).resolves.toEqual({ status: 200 })
    expect(hits).toBe(1)
  })

  it('tries again when nothing comes back', async () => {
    answer = (res, hit) => {
      if (hit > 1) ok(res)
    }
    await expect(fetcher(url())).resolves.toEqual({ status: 200 })
    expect(hits).toBe(2)
  })

  it('tries again when the body stops halfway', async () => {
    answer = (res, hit) => {
      if (hit > 1) ok(res)
      else res.write('{"sta')
    }
    await expect(fetcher(url())).resolves.toEqual({ status: 200 })
    expect(hits).toBe(2)
  })

  it('waits longer the second time, for a connection that is only slow', async () => {
    answer = res => void setTimeout(() => ok(res), 300)
    await expect(fetcher(url())).resolves.toEqual({ status: 200 })
    expect(hits).toBe(2)
  })

  it('gives up after the second try', async () => {
    answer = () => {}
    await expect(fetcher(url())).rejects.toBeInstanceOf(StalledError)
    expect(hits).toBe(2)
  })

  it('never retries an error status', async () => {
    answer = (res) => {
      res.statusCode = 404
      res.end()
    }
    const error = await fetcher(url()).catch((err: unknown) => err)
    expect(error).toBeInstanceOf(FetchError)
    expect((error as FetchError).status).toBe(404)
    expect(hits).toBe(1)
  })

  it('says when a closed route runs again', async () => {
    answer = (res) => {
      res.statusCode = 404
      res.end('{"status":404,"error":{"code":"CLOSED","nextServiceAt":"2026-12-27T03:52:00+07:00"}}')
    }
    await expect(fetcher(url())).rejects.toMatchObject({ status: 404, nextServiceAt: '2026-12-27T03:52:00+07:00' })
  })

  it('has no restart time for any other error', async () => {
    answer = (res) => {
      res.statusCode = 404
      res.end('{"status":404,"error":{"code":"NO_ROUTE"}}')
    }
    await expect(fetcher(url())).rejects.toMatchObject({ status: 404, nextServiceAt: null })
  })

  it('keeps the error status when its body never ends', async () => {
    answer = (res) => {
      res.statusCode = 404
      res.write('{"sta')
    }
    await expect(fetcher(url())).rejects.toMatchObject({ status: 404, nextServiceAt: null })
    expect(hits).toBe(1)
  })

  it('never retries a failed connection', async () => {
    answer = res => void res.destroy()
    await expect(fetcher(url())).rejects.toBeInstanceOf(TypeError)
    expect(hits).toBe(1)
  })
})
