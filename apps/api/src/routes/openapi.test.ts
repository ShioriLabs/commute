import { beforeAll, describe, expect, it } from 'vitest'
import app from 'app'

// Check the generated OpenAPI document. Fails when a public route has no annotation.

interface Spec {
  openapi: string
  info: { title: string, version: string, description?: string }
  servers?: { url: string }[]
  tags?: { name: string }[]
  paths: Record<string, Record<string, { summary?: string, tags?: string[], responses?: Record<string, unknown> }>>
  components?: { schemas?: Record<string, { description?: string, title?: string }> }
}

let spec: Spec

beforeAll(async () => {
  const res = await app.request('/openapi.json')
  expect(res.status).toBe(200)
  spec = await res.json() as Spec
})

/** Every public read route. Keep in step with the annotated handlers. */
const PUBLIC_ROUTES = [
  '/stations',
  '/stations/{operator}',
  '/stations/{operator}/{stationCode}',
  '/stations/{operator}/{stationCode}/headway',
  '/stations/{operator}/{stationCode}/density',
  '/stations/{operator}/{stationCode}/timetable',
  '/stations/{operator}/{stationCode}/timetable/grouped',
  '/stations/{operator}/{stationCode}/timetable/{line}',
  '/stations/{operator}/{stationCode}/transfers',
  '/stations/{operator}/{stationCode}/exits',
  '/hubs',
  '/hubs/{slug}',
  '/lines/{operator}/{lineCode}',
  '/fares/{from}/{to}',
  '/operators'
]

describe('GET /openapi.json', () => {
  it('serves a valid OpenAPI 3.1 document', () => {
    expect(spec.openapi).toMatch(/^3\.1\./)
    // This names the class in generated clients.
    expect(spec.info.title).toBe('Commute Data API')
    expect(spec.info.version).toBeTruthy()
  })

  it('points at the production server', () => {
    expect(spec.servers?.[0]?.url).toBe('https://api.commute.shiorilabs.id')
  })

  // The prose is Indonesian, so check field names and the JSON example.
  it('explains the response envelope, which every route shares', () => {
    expect(spec.info.description).toContain('`status`')
    expect(spec.info.description).toContain('`data`')
    expect(spec.info.description).toContain('`error`')
    expect(spec.info.description).toContain('"status": 200')
    expect(spec.info.description).toContain('"code": "NOT_FOUND"')
  })
})

/** Read routes from Hono; the document leaves out unannotated ones. */
function registeredRoutes() {
  const routes = (app as unknown as { routes: { path: string, method: string }[] }).routes
  return [...new Set(
    routes
      .filter(route => route.method === 'GET')
      // CORS middleware, not a route.
      .filter(route => route.path !== '/*')
      // These describe the API.
      .filter(route => route.path !== '/openapi.json')
      // Undocumented on purpose.
      .filter(route => !/^\/(sync|cache|_internal|uploads)\b/.test(route.path))
      // Hono writes `:param`, OpenAPI `{param}`.
      .map(route => route.path.replace(/:(\w+)/g, '{$1}'))
  )]
}

describe('coverage', () => {
  it.each(PUBLIC_ROUTES)('documents %s', (path) => {
    expect(Object.keys(spec.paths)).toContain(path)
  })

  it('documents no route beyond the known public set', () => {
    expect(Object.keys(spec.paths).sort()).toEqual([...PUBLIC_ROUTES].sort())
  })

  // Names any route you forgot to annotate.
  it('describes every public GET the app actually serves', () => {
    const undocumented = registeredRoutes().filter(path => !(path in spec.paths))
    expect(undocumented, `these routes are served but undocumented: ${undocumented.join(', ')}`).toEqual([])
  })

  it('describes nothing the app does not serve', () => {
    const registered = registeredRoutes()
    const phantom = Object.keys(spec.paths).filter(path => !registered.includes(path))
    expect(phantom, `documented but not served: ${phantom.join(', ')}`).toEqual([])
  })

  it('gives every route a summary and a tag', () => {
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const [method, op] of Object.entries(methods)) {
        expect(op.summary, `${method.toUpperCase()} ${path} has no summary`).toBeTruthy()
        expect(op.tags?.length, `${method.toUpperCase()} ${path} has no tag`).toBeGreaterThan(0)
      }
    }
  })

  it('describes a 200 for every route', () => {
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const op of Object.values(methods)) {
        expect(Object.keys(op.responses ?? {}), `${path} documents no 200`).toContain('200')
      }
    }
  })
})

// Never mount these: they change data without credentials.
describe('maintenance routes', () => {
  it.each([
    ['POST', '/sync/stations/KCI'],
    ['DELETE', '/cache/stations/bust'],
    ['DELETE', '/cache/searchables/bust']
  ])('%s %s is not served', async (method, path) => {
    const res = await app.request(path, { method })
    expect(res.status).toBe(404)
  })

  // The two deliberate writes. See routes/uploads.ts and routes/discord.ts.
  it('registers no mutating route but the trip-log upload and Discord', () => {
    const routes = (app as unknown as { routes: { method: string, path: string }[] }).routes
    const mutating = routes
      .filter(r => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method))
      .map(r => `${r.method} ${r.path}`)
    expect(mutating, `unexpected mutating routes: ${mutating.join(', ')}`).toEqual(['POST /_internal/discord', 'POST /uploads/trips'])
  })
})

describe('what must never be published', () => {
  // These change data or serve one consumer.
  it.each(['sync', 'cache', '_internal', 'uploads'])('leaks no %s route', (segment) => {
    const leaked = Object.keys(spec.paths).filter(path => path.includes(segment))
    expect(leaked).toEqual([])
  })

  it('documents no write method anywhere', () => {
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const method of Object.keys(methods)) {
        expect(['get', 'head', 'options'], `${path} exposes ${method}`).toContain(method)
      }
    }
  })
})

describe('schema integrity', () => {
  it('resolves every $ref against components', () => {
    const refs: string[] = []
    JSON.stringify(spec, (key, value) => {
      if (key === '$ref' && typeof value === 'string') refs.push(value)
      return value as unknown
    })

    for (const ref of refs) {
      expect(ref, `unexpected $ref target: ${ref}`).toMatch(/^#\/components\/schemas\//)
      const name = ref.replace('#/components/schemas/', '')
      expect(spec.components?.schemas?.[name], `dangling $ref: ${ref}`).toBeDefined()
    }
  })

  it('derives the operator enum from constants, so a new operator cannot drift out', () => {
    const json = JSON.stringify(spec)
    for (const code of ['KCI', 'MRTJ', 'LRTJ', 'LRTJBDB', 'TJ', 'APCGK']) {
      expect(json, `operator ${code} missing from the spec`).toContain(`"${code}"`)
    }
    // NUL is internal.
    expect(json).not.toContain('"NUL"')
  })
})

// Every schema needs a description. `v.metadata({ ref })` must come last in the pipe, or it is dropped.
describe('components/schemas', () => {
  it('registers shared shapes rather than inlining them', () => {
    const schemas = spec.components?.schemas ?? {}
    expect(Object.keys(schemas).length).toBeGreaterThan(15)
    expect(JSON.stringify(spec.paths)).toContain('#/components/schemas/Station')
  })

  it('describes every registered schema', () => {
    const undescribed = Object.entries(spec.components?.schemas ?? {})
      .filter(([, schema]) => !schema.description)
      .map(([name]) => name)

    expect(
      undescribed,
      `undescribed schemas (is v.metadata({ ref }) last in the pipe?): ${undescribed.join(', ')}`
    ).toEqual([])
  })
})

// The reference lives on CDP; keep it off the worker.
describe('GET /docs', () => {
  it('is not served by the API', async () => {
    const res = await app.request('/docs')
    expect(res.status).toBe(404)
  })

  it('points readers at the reference from the spec itself', () => {
    expect(spec.info.description).toContain('data.commute.shiorilabs.id/docs')
  })
})
