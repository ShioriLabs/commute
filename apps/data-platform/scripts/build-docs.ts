/** Render the API reference to static HTML from /openapi.json. The page must work without JS. */

import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SPEC_URL = process.env.DOCS_SPEC_URL ?? 'https://api.commute.shiorilabs.id/openapi.json'
const OUT = resolve(import.meta.dirname, '../docs.html')

// The parts of OpenAPI this page uses.

interface JSONSchema {
  $ref?: string
  type?: string
  title?: string
  description?: string
  properties?: Record<string, JSONSchema>
  items?: JSONSchema
  required?: string[]
  enum?: string[]
  /** The discriminator, e.g. `type: "RIDE"`. */
  const?: unknown
  examples?: unknown[]
  anyOf?: JSONSchema[]
  /** Discriminated unions use oneOf, not anyOf. */
  oneOf?: JSONSchema[]
  allOf?: JSONSchema[]
}

interface Parameter {
  name: string
  in: string
  required?: boolean
  description?: string
  schema?: JSONSchema
}

interface Operation {
  summary?: string
  description?: string
  tags?: string[]
  parameters?: Parameter[]
  responses?: Record<string, { description?: string, content?: Record<string, { schema?: JSONSchema }> }>
}

interface Spec {
  info: { title: string, version: string, description?: string, license?: { name: string } }
  servers?: { url: string, description?: string }[]
  tags?: { name: string, description?: string }[]
  paths: Record<string, Record<string, Operation>>
  components?: { schemas?: Record<string, JSONSchema> }
}

/** Named schemas, set once per render. */
let components: Record<string, JSONSchema> = {}

/** `#/components/schemas/Station` to `Station`, else ''. */
const refName = (schema: JSONSchema | undefined): string =>
  schema?.$ref?.replace('#/components/schemas/', '') ?? ''

// Signage colours

/** Bar colour per tag. Hardcode it; theme/line-colors.ts pulls in all of NETWORK. */
const TAG_ACCENT: Record<string, string> = {
  'Stasiun': '#25B8EB', // KCI Commuter Line
  'Lin': '#ca2a51', // MRT Jakarta
  'Pumpunan Moda': '#F26324', // LRT Jakarta
  'Tarif': '#96C83E', // KCI Rangkasbitung
  'Operator': '#21409A' // LRT Jabodebek Cibubur
}

const tagAccent = (tag: string | undefined): string =>
  (tag && TAG_ACCENT[tag]) || 'var(--color-accent)'

// Helpers

const esc = (value: string): string =>
  value.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c))

/** Turn `backticks` into inline code, nothing else. */
const ticks = (value: string): string =>
  esc(value).replace(/`([^`]+)`/g, '<code>$1</code>')

/** Highlight `{param}` segments. */
const pathHTML = (path: string): string =>
  esc(path).replace(/\{(\w+)\}/g, '<span class="text-accent">{$1}</span>')

/** Emphasise the last segment, since most paths start alike. */
const pathSplitHTML = (path: string): string => {
  const cut = path.lastIndexOf('/')
  if (cut <= 0) return `<span class="font-semibold text-white">${pathHTML(path)}</span>`
  // Dim the params before the tail.
  const head = pathHTML(path.slice(0, cut)).replace(/text-accent/g, 'text-accent/45')
  return `<span class="text-white/40">${head}</span>`
    + `<span class="font-semibold text-white">${pathHTML(path.slice(cut))}</span>`
}

/** Known licences and their URLs. Others show as plain text. */
const LICENSE_URL: Record<string, string> = {
  'ODbL-1.0': 'https://opendatacommons.org/licenses/odbl/1-0/',
  'MIT': 'https://opensource.org/licenses/MIT',
  'CC-BY-4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC-BY-SA-4.0': 'https://creativecommons.org/licenses/by-sa/4.0/'
}

const licenseHTML = (license: { name: string } | undefined): string => {
  if (!license) return ''
  const url = LICENSE_URL[license.name]
  if (!url) return ` · ${esc(license.name)}`
  return ` · <a href="${esc(url)}" class="underline decoration-white/20 underline-offset-2 transition-colors hover:text-white/60 hover:decoration-white/40">${esc(license.name)}</a>`
}

const slug = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Copy button for a code block. Ships `hidden`; src/docs.ts reveals it. */
const copyButton = (label: string): string =>
  `<button type="button" class="copy absolute right-2 top-2 z-10 rounded border border-line/70 bg-plate/90 px-2 py-1 font-mono text-[9.5px] uppercase tracking-wider text-white/40 backdrop-blur-sm transition-colors hover:border-accent/50 hover:text-white/80" `
  + `hidden aria-label="${esc(label)}">Salin</button>`

/** A schema as an indented field list, three levels deep at most. */
function schemaHTML(schema: JSONSchema | undefined, depth = 0): string {
  if (!schema || depth > 3) return ''

  // Stop at references; each shape is listed once under Skema.
  if (schema.$ref) return ''

  // Discriminated unions use oneOf.
  const union = schema.anyOf ?? schema.oneOf
  if (union?.length) {
    /** `anyOf: [T, null]` to T | null. */
    const nonNull = union.filter(s => s.type !== 'null')
    const nullable = union.length !== nonNull.length
    if (nonNull.length === 1) {
      return schemaHTML({ ...nonNull[0]!, description: schema.description ?? nonNull[0]!.description }, depth)
        + (nullable ? '<span class="ml-1 text-white/30">| null</span>' : '')
    }
    /** Every branch of a union, labelled by its `const`. */
    const branches = nonNull.map((branch) => {
      const discriminator = Object.entries(branch.properties ?? {})
        .find(([, p]) => typeof p.const === 'string')
      const label = discriminator
        ? `<code>${esc(discriminator[0])}: ${esc(String(discriminator[1].const))}</code>`
        : `bentuk ${nonNull.indexOf(branch) + 1}`
      return `<div class="mt-2 first:mt-0">`
        + `<p class="font-mono text-[10px] uppercase tracking-wider text-white/30">${label}</p>`
        + `<div class="mt-1">${schemaHTML(branch, depth + 1)}</div>`
        + `</div>`
    }).join('')
    return `<div class="border-l border-line/70 pl-3">${branches}</div>`
  }

  if (schema.type === 'array' && schema.items) {
    return `<span class="text-white/45">array berisi</span> ${schemaHTML(schema.items, depth)}`
  }

  if (schema.type === 'object' && schema.properties) {
    const required = new Set(schema.required ?? [])
    const rows = Object.entries(schema.properties).map(([name, prop]) => {
      const isRequired = required.has(name)
      const kind = prop.enum
        ? prop.enum.map(v => `<code>${esc(String(v))}</code>`).join(' ')
        : typeLabel(prop)
      const note = prop.description ? `<p class="mt-0.5 w-full max-w-[68ch] text-[12px] leading-snug text-white/45">${ticks(prop.description)}</p>` : ''
      // Go into objects, arrays of objects and unions.
      const inner = prop.type === 'array' ? prop.items : prop
      /** Skip nullable scalars; the type chip shows them. */
      const branches = (inner?.anyOf ?? inner?.oneOf ?? []).filter(b => b.type !== 'null')
      const isObjectUnion = branches.length > 1 && branches.every(b => b.type === 'object' || b.$ref)
      const nested = (inner && !inner.$ref && (inner.type === 'object' || isObjectUnion))
        ? `<div class="mt-1.5 border-l border-line/70 pl-3">${schemaHTML(inner, depth + 1)}</div>`
        : ''
      return `<div class="py-1.5">`
        + `<div class="flex flex-wrap items-baseline gap-x-2">`
        + `<code class="text-[13px] text-white/90">${esc(name)}</code>`
        + `<span class="font-mono text-[10px] uppercase tracking-wider text-white/35">${kind}</span>`
        + (isRequired ? '' : '<span class="font-mono text-[10px] uppercase tracking-wider text-white/25">opsional</span>')
        + `</div>${note}${nested}</div>`
    })
    return `<div class="divide-y divide-line/40">${rows.join('')}</div>`
  }

  return `<span class="font-mono text-[10px] uppercase tracking-wider text-white/35">${typeLabel(schema)}</span>`
}

function typeLabel(schema: JSONSchema): string {
  // Link a `$ref` to its entry under Skema.
  const ref = refName(schema)
  if (ref) {
    return `<a href="#skema-${slug(ref)}" class="text-white/60 underline decoration-white/20 underline-offset-2 transition-colors hover:text-accent hover:decoration-accent/50">${esc(ref)}</a>`
  }

  // A `const` has no `type`, so show its value.
  if (schema.const !== undefined) return String(schema.const)
  if (schema.enum) return 'enum'

  // Unwrap nullable types, or they show as "any".
  const union = schema.anyOf ?? schema.oneOf
  if (union?.length) {
    const nonNull = union.filter(s => s.type !== 'null')
    if (nonNull.length === 1) return typeLabel(nonNull[0]!)
    if (nonNull.length > 1) {
      // Collapse equal labels, or unions read "object | object".
      const labels = [...new Set(nonNull.map(typeLabel))]
      return labels.length === 1 ? labels[0]! : labels.join(' | ')
    }
    return 'null'
  }

  if (schema.allOf?.length === 1) return typeLabel(schema.allOf[0]!)
  if (schema.type === 'array') return `${schema.items ? typeLabel(schema.items) : 'any'}[]`
  return schema.type ?? 'any'
}

/** A sample value from the schema's `examples`. */
function exampleValue(schema: JSONSchema | undefined, depth = 0): unknown {
  // Guard against self-reference. A lower cap cuts real payloads.
  if (!schema || depth > 8) return null
  if (schema.examples?.length) return schema.examples[0]
  if (schema.enum?.length) return schema.enum[0]

  if (schema.anyOf?.length) {
    const nonNull = schema.anyOf.find(s => s.type !== 'null')
    return nonNull ? exampleValue(nonNull, depth) : null
  }
  if (schema.type === 'array') return [exampleValue(schema.items, depth + 1)]
  if (schema.type === 'object' && schema.properties) {
    return Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, exampleValue(v, depth + 1)])
    )
  }
  if (schema.type === 'number') return 0
  if (schema.type === 'boolean') return true
  return 'string'
}

/** Colour JSON that is already escaped. */
function jsonHTML(value: unknown): string {
  return esc(JSON.stringify(value, null, 2) ?? 'null')
    .replace(/&quot;([^&]*?)&quot;(\s*:)/g, '<span class="text-accent/80">&quot;$1&quot;</span>$2')
    .replace(/:\s*&quot;([^&]*?)&quot;/g, ': <span class="text-emerald-300/80">&quot;$1&quot;</span>')
    .replace(/:\s*(-?\d+\.?\d*)/g, ': <span class="text-white">$1</span>')
    .replace(/:\s*(true|false)/g, ': <span class="text-white">$1</span>')
    .replace(/:\s*null/g, ': <span class="text-white/30">null</span>')
}

// Page rendering

/** Shared by the row and its sidebar link. */
const anchorOf = (method: string, path: string, index: number): string =>
  `${slug(method + path)}-${index}`

function operationHTML(path: string, method: string, op: Operation, anchor: string): string {
  const params = op.parameters ?? []
  const pathParams = params.filter(p => p.in === 'path')
  const queryParams = params.filter(p => p.in === 'query')

  /** A small label with a rule before it. */
  const eyebrow = (label: string): string =>
    `<p class="flex items-center gap-2.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-white/30">`
    + `<span class="h-px w-4 bg-white/15"></span>${esc(label)}</p>`

  const paramRows = (list: Parameter[], label: string): string => {
    if (!list.length) return ''
    return `<div class="mt-6">${eyebrow(label)}`
      + `<div class="mt-2 divide-y divide-line/40">`
      + list.map(p => `<div class="py-2">`
        + `<div class="flex flex-wrap items-baseline gap-x-2.5">`
        + `<code class="text-[13px] font-medium text-white/90">${esc(p.name)}</code>`
        + `<span class="font-mono text-[10px] uppercase tracking-wider text-white/30">${p.schema ? typeLabel(p.schema) : 'string'}</span>`
        // Keep the marker softer than the name.
        + (p.required ? '<span class="font-mono text-[9.5px] uppercase tracking-wider text-accent/55">wajib</span>' : '')
        + (p.schema?.examples?.[0] !== undefined
          ? `<code class="ml-auto font-mono text-[12px] text-white/35">${esc(String(p.schema.examples[0]))}</code>`
          : '')
        + `</div>`
        + (p.description ? `<p class="mt-1 w-full max-w-[68ch] text-[12px] leading-snug text-white/45">${ticks(p.description)}</p>` : '')
        + `</div>`).join('')
      + `</div></div>`
  }

  // Tabs by radio inputs, so they work without JS. Keep `name` unique per endpoint.
  const entries = Object.entries(op.responses ?? {})
  const tabs = entries.map((_, i) =>
    `<input type="radio" name="res-${anchor}" id="res-${anchor}-${i}" class="res-radio" data-res="${i}"${i === 0 ? ' checked' : ''} />`
  ).join('')

  const tabLabels = entries.map(([code], i) => {
    const ok = code.startsWith('2')
    const dot = ok ? 'bg-emerald-300/80' : 'bg-amber-300/80'
    return `<label for="res-${anchor}-${i}" class="flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 font-mono text-[11px] text-white/35 transition-colors hover:text-white/70 res-tab" data-res="${i}">`
      + `<span class="h-1.5 w-1.5 rounded-full ${dot}"></span>${esc(code)}</label>`
  }).join('')

  const tabPanels = entries.map(([code, res], i) => {
    const schema = res.content?.['application/json']?.schema
    // Prefer the live body, else the schema's example.
    const live = code.startsWith('2') ? liveExamples.get(`${method} ${path}`) : undefined
    const payload = live ?? (schema ? exampleValue(schema) : undefined)
    const json = payload === undefined ? '' : JSON.stringify(payload, null, 2)

    return `<div class="res-panel" data-res="${i}">`
      + `<p class="max-w-[68ch] px-3.5 py-2.5 text-[12px] leading-snug text-white/45">${esc(res.description ?? '')}</p>`
      + (json
        ? `<div class="relative border-t border-line/50">`
        + copyButton('Salin respons')
        + `<pre class="overflow-x-auto bg-plate p-3.5 pr-12 font-mono text-[11.5px] leading-relaxed"><code>${jsonHTML(payload)}</code></pre>`
        + `</div>`
        : '')
      + `</div>`
  }).join('')

  /** Show the 2xx schema beside the parameters. */
  const okSchema = entries.find(([code]) => code.startsWith('2'))?.[1]
    ?.content?.['application/json']?.schema

  // Match English paths and Indonesian summaries.
  const search = [method, path, op.summary ?? ''].join(' ').toLowerCase()

  return `<details id="${anchor}" class="group scroll-mt-24" data-endpoint data-search="${esc(search)}">`
    // Match overlay/departures.ts.
    + `<summary class="flex cursor-pointer items-center gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.025]">`
    + `<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background: ${tagAccent(op.tags?.[0])}"></span>`
    // Shrink below md:, or long paths push the chip off screen.
    + `<code class="min-w-0 truncate font-mono text-[13.5px] tracking-tight sm:text-[14.5px] md:shrink-0 md:overflow-visible">${pathSplitHTML(path)}</code>`
    + `<span class="ml-auto hidden min-w-0 truncate text-right text-[12.5px] text-white/35 md:block">${esc(op.summary ?? '')}</span>`
    // Muted, since every endpoint is GET.
    + `<span class="shrink-0 bg-white/[0.07] px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase tracking-[0.12em] text-white/40">${esc(method)}</span>`
    + `<svg class="chev h-3 w-3 shrink-0 text-white/25 transition-transform duration-200 group-hover:text-white/50" viewBox="0 0 12 12" fill="none" aria-hidden="true">`
    + `<path d="M4.2 2.4 8 6l-3.8 3.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    + `</summary>`
    // Two columns from lg:, fields beside the payload.
    + `<div class="grid gap-8 border-t border-line/40 bg-plate/40 px-4 pb-8 pt-5 lg:grid-cols-[minmax(0,1fr)_26rem]">`
    + `<div class="min-w-0">`
    + (op.description ? `<p class="w-full max-w-[62ch] whitespace-pre-line text-[13.5px] leading-relaxed text-white/55">${ticks(op.description)}</p>` : '')
    + paramRows(pathParams, 'Parameter path')
    + paramRows(queryParams, 'Parameter query')
    + (okSchema ? `<div class="mt-6">${eyebrow('Bentuk data')}<div class="mt-2">${schemaHTML(okSchema)}</div></div>` : '')
    + `</div>`
    + `<div class="min-w-0 lg:sticky lg:top-24 lg:self-start">`
    + `<div class="border border-line/50 bg-plate/80 backdrop-blur-[6px]">`
    + tabs
    + `<div class="flex items-center gap-1 border-b border-line/50 px-2 py-1.5">${tabLabels}</div>`
    + tabPanels
    + `</div></div>`
    + `</div></details>`
}

/** An operation's markup, and what the sidebar needs. */
interface Entry {
  anchor: string
  path: string
  summary: string
  html: string
}

function render(spec: Spec): string {
  components = spec.components?.schemas ?? {}
  const byTag = new Map<string, Entry[]>()
  let index = 0

  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const tag = op.tags?.[0] ?? 'Lainnya'
      const anchor = anchorOf(method, path, index++)
      const html = operationHTML(path, method, op, anchor)
      byTag.set(tag, [...(byTag.get(tag) ?? []), { anchor, path, summary: op.summary ?? '', html }])
    }
  }

  const order = (spec.tags ?? []).map(t => t.name).filter(name => byTag.has(name))
  for (const tag of byTag.keys()) if (!order.includes(tag)) order.push(tag)

  const tagDescription = new Map((spec.tags ?? []).map(t => [t.name, t.description ?? '']))

  // Renaming a tag breaks its deep links.
  /** The sidebar. `data-spy` pairs each group with its section. */
  const nav = order.map((tag) => {
    const entries = byTag.get(tag)!
    /** Label by summary; paths look alike. */
    const links = entries.map(e =>
      `<a href="#${e.anchor}" class="block truncate rounded py-[3px] pl-[15px] text-[12px] text-white/35 transition-colors hover:text-white/75" title="${esc(e.path)}">${esc(e.summary || e.path)}</a>`
    ).join('')

    return `<div class="nav-group" data-spy="${slug(tag)}" style="--nav-accent: ${tagAccent(tag)}">`
      + `<a href="#${slug(tag)}" class="nav-head flex items-center gap-2 rounded px-2 py-1 text-[13px] text-white/60 transition-colors hover:text-white">`
      + `<span class="nav-dot h-1.5 w-1.5 shrink-0 rounded-full transition-transform" style="background: ${tagAccent(tag)}"></span>`
      + `<span class="min-w-0 flex-1 truncate">${esc(tag)}</span>`
      + `<span class="font-mono text-[9.5px] text-white/25">${entries.length}</span>`
      + `</a>`
      + `<div class="mt-0.5 mb-3 ml-2 border-l border-line/60 pl-1">${links}</div>`
      + `</div>`
  }).join('')

  const sections = order.map((tag, i) => {
    const rows = byTag.get(tag)!
    // Only the first section gets `.rise`; lower ones would animate off screen.
    return `<section id="${slug(tag)}" class="scroll-mt-24 ${i === 0 ? 'rise pt-12' : 'pt-24'}"${i === 0 ? ' style="animation-delay: 520ms"' : ''}>`
      // Match `.sign`.
      + `<div class="border-l-[3px] pl-4" style="border-color: ${tagAccent(tag)}">`
      + `<h2 class="text-[26px] font-bold tracking-tight text-white sm:text-[30px]">${esc(tag)}</h2>`
      + (tagDescription.get(tag) ? `<p class="mt-2 w-full max-w-[58ch] text-[14px] leading-relaxed text-white/45">${esc(tagDescription.get(tag)!)}</p>` : '')
      + `</div>`
      // Match overlay/departures.ts.
      + `<div class="mt-6 divide-y divide-line/50 border border-line/50 bg-plate/70 backdrop-blur-[6px]">${rows.map(r => r.html).join('')}</div>`
      + `</section>`
  }).join('')

  /** List only the schemas in use. */
  const referenced = new Set(
    [...JSON.stringify({ paths: spec.paths, components })
      .matchAll(/#\/components\/schemas\/([A-Za-z0-9_]+)/g)]
      .map(m => m[1]!)
  )
  const schemaNames = Object.keys(components).filter(n => referenced.has(n)).sort()

  /** The sidebar group of named shapes. */
  const schemaNav = (names: string[]): string => names.length
    ? `<div class="nav-group" data-spy="skema" style="--nav-accent: var(--color-accent)">`
    + `<a href="#skema" class="nav-head flex items-center gap-2 rounded px-2 py-1 text-[13px] text-white/60 transition-colors hover:text-white">`
    + `<span class="nav-dot h-1.5 w-1.5 shrink-0 rounded-full transition-transform" style="background: var(--color-accent)"></span>`
    + `<span class="min-w-0 flex-1 truncate">Skema</span>`
    + `<span class="font-mono text-[9.5px] text-white/25">${names.length}</span>`
    + `</a>`
    + `<div class="mt-0.5 mb-3 ml-2 border-l border-line/60 pl-1">`
    + names.map(n => `<a href="#skema-${slug(n)}" class="block truncate rounded py-[3px] pl-[15px] font-mono text-[11.5px] text-white/35 transition-colors hover:text-white/75">${esc(n)}</a>`).join('')
    + `</div></div>`
    : ''

  const schemaSection = schemaNames.length
    ? `<section id="skema" class="scroll-mt-24 pt-24">`
    + `<div class="border-l-[3px] pl-4" style="border-color: var(--color-accent)">`
    + `<h2 class="text-[26px] font-bold tracking-tight text-white sm:text-[30px]">Skema</h2>`
    + `<p class="mt-2 w-full max-w-[58ch] text-[14px] leading-relaxed text-white/45">Bentuk data yang dipakai berulang di beberapa endpoint. Tipe di atas menautkan ke sini.</p>`
    + `</div>`
    + `<div class="mt-6 divide-y divide-line/50 border border-line/50 bg-plate/70 backdrop-blur-[6px]">`
    + schemaNames.map((name) => {
      const schema = components[name]!
      return `<details id="skema-${slug(name)}" class="group scroll-mt-24" data-schema>`
        + `<summary class="flex cursor-pointer items-center gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.025]">`
        + `<code class="min-w-0 shrink-0 font-mono text-[14.5px] font-semibold tracking-tight text-white">${esc(name)}</code>`
        + (schema.description
          ? `<span class="ml-auto hidden min-w-0 truncate text-right text-[12.5px] text-white/35 md:block">${esc(schema.description)}</span>`
          : '<span class="ml-auto"></span>')
        + `<svg class="chev h-3 w-3 shrink-0 text-white/25 transition-transform duration-200 group-hover:text-white/50" viewBox="0 0 12 12" fill="none" aria-hidden="true">`
        + `<path d="M4.2 2.4 8 6l-3.8 3.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`
        + `</summary>`
        + `<div class="border-t border-line/40 bg-plate/40 px-4 pb-6 pt-4">`
        + (schema.description ? `<p class="mb-4 max-w-[62ch] text-[13.5px] leading-relaxed text-white/55">${ticks(schema.description)}</p>` : '')
        + schemaHTML({ ...schema, $ref: undefined })
        + `</div></details>`
    }).join('')
    + `</div></section>`
    : ''

  // Read code labels from the enum descriptions in apps/schemas/src/common.ts.
  const dictionaries: { title: string, entries: [string, string][] }[] = []
  const seenDict = new Set<string>()

  const collectEnums = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const item of node) collectEnums(item)
      return
    }
    const schema = node as JSONSchema
    if (schema.enum?.length && schema.title && schema.description && !seenDict.has(schema.title)) {
      const pairs = [...schema.description.matchAll(/`([A-Z0-9_]+)`: ([^·.]+)/g)]
        .map(m => [m[1]!, m[2]!.trim()] as [string, string])
      if (pairs.length > 1) {
        seenDict.add(schema.title)
        dictionaries.push({ title: schema.title, entries: pairs })
      }
    }
    for (const value of Object.values(schema)) collectEnums(value)
  }
  collectEnums(spec.paths)
  collectEnums(components)

  const DICT_LABEL: Record<string, string> = {
    'Operator code': 'Operator',
    'Region code': 'Wilayah',
    'Amenity type': 'Fasilitas'
  }

  const dictionarySection = dictionaries.length
    ? `<section id="kamus" class="scroll-mt-24 pt-24">`
    + `<div class="border-l-[3px] pl-4" style="border-color: var(--color-accent)">`
    + `<h2 class="text-[26px] font-bold tracking-tight text-white sm:text-[30px]">Kamus</h2>`
    + `<p class="mt-2 w-full max-w-[58ch] text-[14px] leading-relaxed text-white/45">Arti kode-kode yang dipakai di seluruh API.</p>`
    + `</div>`
    + `<div class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">`
    + dictionaries.map(d =>
      `<div class="border border-line/50 bg-plate/70 backdrop-blur-[6px]">`
      + `<p class="border-b border-line/50 px-4 py-2.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-white/40">${esc(DICT_LABEL[d.title] ?? d.title)}</p>`
      + `<dl class="divide-y divide-line/40">`
      + d.entries.map(([code, label]) =>
        `<div class="flex items-baseline gap-3 px-4 py-2">`
        + `<dt class="shrink-0 font-mono text-[11.5px] text-accent/80">${esc(code)}</dt>`
        + `<dd class="min-w-0 flex-1 text-right text-[12.5px] text-white/60">${esc(label)}</dd>`
        + `</div>`).join('')
      + `</dl></div>`).join('')
    + `</div></section>`
    : ''

  const dictionaryNav = dictionaries.length
    ? `<div class="nav-group" data-spy="kamus" style="--nav-accent: var(--color-accent)">`
    + `<a href="#kamus" class="nav-head flex items-center gap-2 rounded px-2 py-1 text-[13px] text-white/60 transition-colors hover:text-white">`
    + `<span class="nav-dot h-1.5 w-1.5 shrink-0 rounded-full transition-transform" style="background: var(--color-accent)"></span>`
    + `<span class="min-w-0 flex-1 truncate">Kamus</span>`
    + `<span class="font-mono text-[9.5px] text-white/25">${dictionaries.length}</span>`
    + `</a></div>`
    : ''

  /** The jump bar below lg:, where the sidebar is hidden. */
  const chips = [
    ...order.map(tag => ({ id: slug(tag), label: tag, colour: tagAccent(tag) })),
    ...(schemaNames.length ? [{ id: 'skema', label: 'Skema', colour: 'var(--color-accent)' }] : []),
    ...(dictionaries.length ? [{ id: 'kamus', label: 'Kamus', colour: 'var(--color-accent)' }] : [])
  ]

  const sectionBar = chips.length
    // Put `.rise` on the inner row, or it shifts the sticky one.
    ? `<div class="no-scrollbar sticky top-0 z-20 -mx-5 overflow-x-auto border-b border-line/50 bg-ink/85 backdrop-blur-md lg:hidden">`
    + `<div class="rise flex w-max items-center gap-1 px-5 py-2.5" style="animation-delay: 460ms">`
    + chips.map(c =>
      `<a href="#${c.id}" data-spy-chip="${c.id}" class="flex shrink-0 items-center gap-1.5 rounded-full border border-line/60 px-3 py-1.5 text-[12.5px] text-white/55 transition-colors">`
      + `<span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background: ${c.colour}"></span>`
      + `${esc(c.label)}</a>`).join('')
    + `</div></div>`
    : ''

  const server = spec.servers?.[0]?.url ?? ''

  // Use only the first plain paragraphs.
  const intro = (spec.info.description ?? '').split('\n\n')[0] ?? ''

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Referensi API · Commute Data Platform</title>
    <meta name="description" content="Referensi endpoint Commute Data API: stasiun, lin, pumpunan moda, tarif, dan operator." />
    <link rel="icon" type="image/png" href="/favicon.png" />
    <link rel="canonical" href="https://data.commute.shiorilabs.id/docs" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Plus+Jakarta+Sans:wght@400;600;800&display=swap" rel="stylesheet" />
    <script type="module" src="/src/docs.ts"></script>
  </head>
  <body class="font-sans text-white/80 antialiased selection:bg-accent/30">
    <!-- The dots, as on the homepage. Never set a background on body; it hides them. -->
    <canvas
      id="docs-field"
      aria-hidden="true"
      class="pointer-events-none fixed inset-0 z-0 h-full w-full"
    ></canvas>
    <!-- The header's fade, and a veil so the text stays readable over the dots. -->
    <div class="pointer-events-none fixed inset-0 z-[1] bg-ink/65"></div>
    <div
      class="pointer-events-none fixed inset-x-0 top-0 z-[1] h-[560px] bg-[linear-gradient(180deg,rgba(13,15,20,0.92)_0%,rgba(13,15,20,0.7)_40%,rgba(13,15,20,0.3)_72%,transparent_100%)]"
    ></div>

    <div class="relative z-10 mx-auto max-w-[1600px] px-5 pt-8 lg:px-10">
      <!-- First in, before the text below it. -->
      <a href="/" class="rise inline-flex items-center" style="animation-delay: 0ms" aria-label="Commute Data Platform">
        <!-- Size by height; the logo is about 3.15:1. -->
        <img src="/logo.svg" alt="Commute Data Platform" width="431" height="137" class="h-9 w-auto sm:h-10" />
      </a>
    </div>

    <div class="relative z-10 mx-auto flex max-w-[1600px] gap-10 px-5 pb-8 lg:px-10">
      <!-- Keep self-start, or the nav is too tall to stick. -->
      <nav class="no-scrollbar sticky top-20 hidden max-h-[calc(100vh-6rem)] w-[13.5rem] shrink-0 self-start overflow-y-auto pb-8 lg:block" style="margin-top: 3.5rem" aria-label="Bagian">
        <!-- Animate inside the nav, never the nav itself, or a deep link leaves it 12px off. -->
        <div class="rise" style="animation-delay: 120ms">
          <p class="font-mono text-[10px] uppercase tracking-[0.16em] text-white/35">Endpoint</p>
          <div class="mt-3 -ml-2">${nav}${schemaNav(schemaNames)}${dictionaryNav}</div>
        </div>
      </nav>

      <main class="min-w-0 flex-1">
        <header class="w-full max-w-[68ch] pt-14">
          <p class="rise font-mono text-[10px] uppercase tracking-[0.18em] text-accent" style="animation-delay: 80ms">Referensi API</p>
          <h1 class="rise sign-shadow mt-4 text-[38px] font-extrabold leading-[0.98] tracking-tight text-white sm:text-5xl lg:text-[56px]" style="animation-delay: 160ms">${esc(spec.info.title)}</h1>
          <p class="rise sign-shadow mt-5 w-full max-w-[54ch] text-[15.5px] leading-relaxed text-white/60" style="animation-delay: 240ms">${esc(intro)}</p>
          <div class="rise mt-7 flex flex-wrap items-center gap-2" style="animation-delay: 320ms">
            <!-- Copyable, since everyone needs it. -->
            <span class="inline-flex items-stretch overflow-hidden rounded border border-line/70 bg-plate">
              <code class="px-2.5 py-1.5 font-mono text-[12px] text-white/70">${esc(server)}</code>
              <button type="button" class="copy border-l border-line/70 px-2 font-mono text-[9.5px] uppercase tracking-wider text-white/40 transition-colors hover:bg-white/[0.04] hover:text-white/80" hidden data-copy="${esc(server)}" aria-label="Salin base URL">Salin</button>
            </span>
            <a href="${esc(server)}/openapi.json" class="rounded border border-line/70 px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-wider text-white/45 hover:border-accent/50 hover:text-white/80">openapi.json</a>
          </div>
          <!-- A link, since the licence section isn't shown on this page. -->
          <p class="rise mt-5 font-mono text-[10px] uppercase tracking-wider text-white/25" style="animation-delay: 360ms">v${esc(spec.info.version)}${licenseHTML(spec.info.license)} · ${Object.keys(spec.paths).length} endpoint</p>
          <p class="rise mt-2 max-w-[54ch] text-[12.5px] leading-relaxed text-white/35" style="animation-delay: 360ms">Datanya bebas dipakai dan diolah, asal sumbernya tetap dicantumkan dan hasil olahannya dibagi dengan lisensi yang sama.</p>
        </header>

        <div class="rise mt-10 w-full max-w-[68ch]" style="animation-delay: 400ms">
          <input
            id="filter"
            type="search"
            placeholder="Cari endpoint…"
            aria-label="Cari endpoint"
            class="w-full rounded border border-line/70 bg-plate px-3 py-2 text-[13.5px] text-white/85 placeholder:text-white/25 focus:border-accent/60 focus:outline-none"
          />
          <p id="filter-empty" hidden class="py-6 text-center text-[13px] text-white/35">Tidak ada endpoint yang cocok.</p>
        </div>

        ${sectionBar}

        ${sections}
        ${schemaSection}
        ${dictionarySection}
      </main>
    </div>

    <!-- Ends like the homepage. Outside the container, so it spans the screen. -->
    <section class="relative z-10 mt-16 flex min-h-[70vh] items-end justify-center overflow-hidden px-6 pb-10">
      <canvas
        id="docs-wordmark"
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 h-full w-full"
      ></canvas>
      <!-- Only the attribution. Brighter than the homepage's, or it can't be read. -->
      <p class="sign-shadow relative text-center font-mono text-[11px] text-white/55">© ${new Date().getFullYear()} Commute Data Platform · Dibuat oleh Shiori Labs</p>
    </section>
  </body>
</html>
`
}

// Live examples

// Fetch real responses at build time, from the parameters' examples.

/** Cut longer arrays. */
const MAX_ARRAY_ITEMS = 2

/** The URL to call, or '' when a parameter has no example. */
function exampleURL(path: string, op: Operation): string {
  let url = path
  for (const p of op.parameters ?? []) {
    const value = p.schema?.examples?.[0]
    if (value === undefined) continue
    if (p.in === 'path') url = url.replace(`{${p.name}}`, encodeURIComponent(String(value)))
  }
  return url.includes('{') ? '' : url
}

/** Keep the first items and mark the rest. Stays valid JSON. */
function truncate(value: unknown): unknown {
  if (Array.isArray(value)) {
    // Never replace a single entry with a marker.
    if (value.length <= MAX_ARRAY_ITEMS + 1) return value.map(truncate)
    const kept = value.slice(0, MAX_ARRAY_ITEMS).map(truncate)
    return [...kept, `… ${value.length - MAX_ARRAY_ITEMS} lainnya`]
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, truncate(v)]))
  }
  return value
}

/** Live bodies by `METHOD path`. A missing one never fails the build. */
const liveExamples = new Map<string, unknown>()

async function collectLiveExamples(spec: Spec, base: string): Promise<void> {
  const wanted: { key: string, url: string }[] = []
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (method !== 'get') continue
      const url = exampleURL(path, op)
      if (url) wanted.push({ key: `${method} ${path}`, url })
    }
  }

  const results = await Promise.all(wanted.map(async ({ key, url }) => {
    try {
      const res = await fetch(base + url, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) return null
      return { key, body: truncate(await res.json()) }
    } catch {
      return null
    }
  }))

  for (const hit of results) if (hit) liveExamples.set(hit.key, hit.body)
  const missed = wanted.length - liveExamples.size
  console.log(
    `live examples: ${liveExamples.size}/${wanted.length} from ${base}`
    + (missed ? ` (${missed} fell back to synthesised)` : '')
  )
}

// Run

/** Fail the build without a spec, never ship stale docs. */
let response: Response
try {
  response = await fetch(SPEC_URL)
} catch (cause) {
  throw new Error(
    `Could not reach ${SPEC_URL}.\n`
    + '  Start the API (cd apps/api && pnpm dev) or point DOCS_SPEC_URL at a\n'
    + '  running one — e.g. DOCS_SPEC_URL=http://localhost:3000/openapi.json.',
    { cause }
  )
}

if (!response.ok) {
  throw new Error(`${SPEC_URL} returned HTTP ${response.status}. Expected the OpenAPI document.`)
}

const spec = await response.json() as Spec

/** The spec's own server, unless DOCS_API_BASE is set. */
const apiBase = process.env.DOCS_API_BASE
  ?? spec.servers?.[0]?.url
  ?? SPEC_URL.replace(/\/openapi\.json$/, '')
await collectLiveExamples(spec, apiBase)

writeFileSync(OUT, render(spec))

const endpoints = Object.values(spec.paths).reduce((n, methods) => n + Object.keys(methods).length, 0)
console.log(`docs.html — ${endpoints} endpoints from ${SPEC_URL}`)
