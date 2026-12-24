/*
 * WCAG audit: opens every page, pane and sheet on phone and desktop, runs axe
 * on each, and writes a report grouped by rule. Needs the dev servers already
 * running (web :5173, API :3000); it never starts them.
 *
 *   pnpm test:a11y                          all scenarios, both viewports
 *   pnpm test:a11y --only station --viewport phone
 *   pnpm test:a11y --theme dark --jobs 4
 *   pnpm test:a11y --out /tmp/a11y --fail-on critical --apca-fail --headed
 *
 * Writes <out>/report.md (read this) and <out>/report.json (raw results).
 * Exits 1 when any axe violation at or above --fail-on (default serious) remains.
 * APCA is advisory (WCAG 3 draft) unless --apca-fail is passed.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium, type Browser, type Page } from 'playwright'
import { APCA_COLLECT, apcaContrast, requiredLc, type ApcaSample, type Rgb } from './lib/apca'
import { newContext, openScenario, SCENARIOS, type Scenario, type Viewport } from './lib/scenarios'

// axe-core's own types aren't a direct dependency under pnpm; take them from the builder.
type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>
type Result = AxeResults['violations'][number]
type ImpactValue = NonNullable<Result['impact']>

const BASE = process.env.A11Y_BASE_URL ?? 'http://localhost:5173'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
const IMPACTS: ImpactValue[] = ['critical', 'serious', 'moderate', 'minor']

interface Run {
  scenario: string
  viewport: Viewport
  scope: string
  setupError?: string
  results?: Pick<AxeResults, 'violations' | 'incomplete'>
  apca?: ApcaSample[]
}

async function audit(page: Page, scope?: string) {
  // [data-dev-only]: the map's debug panel, absent from production.
  // The Tally signup form is third-party markup (it brings its own <main>), not ours to fix.
  let builder = new AxeBuilder({ page }).withTags(TAGS).exclude('[data-dev-only]').exclude('iframe[data-tally-src]')
  if (scope) builder = builder.include(scope)
  const { violations, incomplete } = await builder.analyze()
  return { violations, incomplete }
}

async function runScenario(browser: Browser, scenario: Scenario, viewport: Viewport): Promise<Run[]> {
  const context = await newContext(browser, viewport, scenario, undefined, arg('theme'))
  const page = await context.newPage()
  const base = { scenario: scenario.name, viewport }
  try {
    await openScenario(context, page, scenario, viewport, BASE)
    const apca = (await page.evaluate(`(${APCA_COLLECT})()`) as { samples: ApcaSample[] }).samples
    const runs: Run[] = [{ ...base, scope: 'page', results: await audit(page), apca }]
    const scope = typeof scenario.scope === 'object' ? scenario.scope[viewport] : scenario.scope
    if (scope) {
      if (await page.locator(scope).count()) runs.push({ ...base, scope, results: await audit(page, scope) })
      else runs.push({ ...base, scope, setupError: `${scope} not found` })
    }
    return runs
  } catch (error) {
    return [{ ...base, scope: 'page', setupError: (error as Error).message.split('\n')[0] }]
  } finally {
    await context.close()
  }
}

/* ---------- report ---------- */

interface RuleSummary {
  id: string
  impact: ImpactValue
  help: string
  helpUrl: string
  tags: string[]
  where: Map<string, Set<string>>
  nodes: number
  examples: Map<string, string>
}

function summarise(runs: Run[], kind: 'violations' | 'incomplete') {
  const rules = new Map<string, RuleSummary>()
  for (const run of runs) {
    // A scoped pass repeats a subset of its page pass; count nodes from page passes only.
    for (const result of run.results?.[kind] ?? [] as Result[]) {
      const rule = rules.get(result.id) ?? {
        id: result.id, impact: result.impact ?? 'minor', help: result.help, helpUrl: result.helpUrl,
        tags: result.tags.filter((tag: string) => tag.startsWith('wcag') || tag === 'best-practice'),
        where: new Map(), nodes: 0, examples: new Map()
      }
      const seen = rule.where.get(run.scenario) ?? new Set<string>()
      seen.add(run.viewport + (run.scope === 'page' ? '' : ' sheet'))
      rule.where.set(run.scenario, seen)
      if (run.scope === 'page') rule.nodes += result.nodes.length
      for (const node of result.nodes) {
        const selector = node.target.join(' ')
        if (rule.examples.size < 3 && !rule.examples.has(selector)) rule.examples.set(selector, node.html.slice(0, 200))
      }
      rules.set(result.id, rule)
    }
  }
  return [...rules.values()].sort((a, b) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact) || b.nodes - a.nodes)
}

interface ApcaGroup {
  element: string
  fg: Rgb
  bg: Rgb
  px: number
  weight: number
  lc: number
  need: number
  where: Map<string, Set<string>>
  examples: Map<string, string>
}

const hex = (rgb: Rgb) => '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('')

// Text under its APCA floor, one group per element and font, kept at its worst reading
// (animated text, like the chevron shimmer, reads differently every frame).
function apcaFailures(runs: Run[]) {
  const groups = new Map<string, ApcaGroup>()
  const unknown = new Map<string, Set<string>>()
  for (const run of runs) {
    for (const sample of run.apca ?? []) {
      if (sample.reason) {
        const seen = unknown.get(sample.where) ?? new Set<string>()
        seen.add(`${run.scenario} (${run.viewport})`)
        unknown.set(sample.where, seen)
      }
      if (!sample.fg || !sample.bg || !sample.px || !sample.weight) continue
      const lc = Math.abs(apcaContrast(sample.fg, sample.bg))
      const need = requiredLc(sample.px, sample.weight)
      if (lc >= need) continue
      const key = `${sample.where} ${sample.px} ${sample.weight}`
      const group = groups.get(key) ?? { element: sample.where, fg: sample.fg, bg: sample.bg, px: sample.px, weight: sample.weight, lc, need, where: new Map(), examples: new Map() }
      if (lc < group.lc) Object.assign(group, { fg: sample.fg, bg: sample.bg, lc })
      const seen = group.where.get(run.scenario) ?? new Set<string>()
      seen.add(run.viewport)
      group.where.set(run.scenario, seen)
      if (group.examples.size < 3 && ![...group.examples.values()].includes(sample.text)) group.examples.set(sample.text, sample.text)
      groups.set(key, group)
    }
  }
  const failures = [...groups.values()].sort((a, b) => (b.need - b.lc) - (a.need - a.lc))
  return { failures, unknown }
}

const whereText = (where: Map<string, Set<string>>) => [...where].map(([name, seen]) => `${name} (${[...seen].join(', ')})`).join('; ')

function apcaReport(runs: Run[]): string[] {
  const { failures, unknown } = apcaFailures(runs)
  const lines = [
    '## APCA (advisory)', '',
    'APCA-W3 0.0.98G-4g Lc against the README Bronze levels for non-body text: 90 under 15px (75 at 14px bold),',
    '75 from 15px, 60 from 24px or 16px bold, 45 from 36px or 24px bold. Only text whose centre is on screen and uncovered.',
    ''
  ]
  if (!failures.length) lines.push('No text under its floor.', '')
  else {
    lines.push('| element | text | on | font | Lc | needs | short by | e.g. | in |', '|---|---|---|---|---|---|---|---|---|')
    for (const group of failures) {
      const examples = [...group.examples.keys()].map(text => `"${text.replace(/\|/g, '\\|')}"`).join(', ')
      lines.push(`| \`${group.element}\` | ${hex(group.fg)} | ${hex(group.bg)} | ${group.px}px/${group.weight} | ${group.lc.toFixed(1)} | ${group.need} | ${(group.need - group.lc).toFixed(1)} | ${examples} | ${whereText(group.where)} |`)
    }
    lines.push('')
  }
  if (unknown.size) {
    lines.push('### Measured over a gradient or image (check by eye)', '')
    for (const [where, seen] of unknown) lines.push(`- \`${where}\` in ${[...seen].join('; ')}`)
    lines.push('')
  }
  return lines
}

const MANUAL = [
  'Keyboard: every sheet, pane and the map reachable and operable without a pointer; drag-only sheets have a key path',
  'Focus: visible focus ring everywhere; order follows reading order; focus moves into opened sheets/panes and back on close; Esc closes',
  'Reflow: 320 CSS px wide / 400% zoom without two-way scrolling (1.4.10)',
  'Text spacing override (1.4.12) does not clip text',
  'prefers-reduced-motion respected beyond the pane/sheet keyframes (morphs, map camera, staggers)',
  'Colour-only signals: line colours, density bars, "Udahan" carry a non-colour cue (1.4.1)',
  'Contrast over gradients and images: see the APCA section\'s "check by eye" list',
  'Live departures: changes announced politely (aria-live) without spamming',
  'Screen reader pass (TalkBack / VoiceOver): roundel decks, O/D pair, timetable grid read sensibly'
]

function report(runs: Run[]): string {
  const violations = summarise(runs, 'violations')
  const incomplete = summarise(runs, 'incomplete')
  const lines: string[] = [`# WCAG audit`, '', `${new Date().toISOString()} · ${BASE} · tags: ${TAGS.join(', ')}`, '']

  const failed = runs.filter(run => run.setupError)
  if (failed.length) {
    lines.push('## Setup failed', '')
    for (const run of failed) lines.push(`- **${run.scenario}** (${run.viewport}, ${run.scope}): ${run.setupError}`)
    lines.push('')
  }

  lines.push('## Violations by rule', '')
  if (!violations.length) lines.push('None.', '')
  for (const rule of violations) {
    lines.push(`### ${rule.impact.toUpperCase()} · ${rule.id} · ${rule.nodes} nodes`, '')
    lines.push(`${rule.help} ([docs](${rule.helpUrl}))  `, `Tags: ${rule.tags.join(', ')}  `, `In: ${whereText(rule.where)}`, '')
    for (const [selector, html] of rule.examples) lines.push(`- \`${selector}\``, `  \`\`\`html`, `  ${html.replace(/\n/g, ' ')}`, '  ```')
    lines.push('')
  }

  lines.push(...apcaReport(runs))

  lines.push('## Per scenario', '', '| scenario | viewport | scope | critical | serious | moderate | minor | needs review |', '|---|---|---|---|---|---|---|---|')
  for (const run of runs) {
    if (run.setupError) {
      lines.push(`| ${run.scenario} | ${run.viewport} | ${run.scope} | SETUP FAILED | | | | |`)
      continue
    }
    const count = (impact: ImpactValue) => run.results!.violations.filter((v: Result) => v.impact === impact).length
    lines.push(`| ${run.scenario} | ${run.viewport} | ${run.scope} | ${IMPACTS.map(count).join(' | ')} | ${run.results!.incomplete.length} |`)
  }
  lines.push('')

  lines.push('## Needs manual review (axe incomplete)', '')
  for (const rule of incomplete) lines.push(`- **${rule.id}** (${rule.impact}): ${rule.help}, in ${rule.where.size} scenario(s), e.g. \`${[...rule.examples.keys()][0] ?? ''}\``)
  lines.push('', '## Manual checklist (axe cannot check these)', '', ...MANUAL.map(item => `- [ ] ${item}`), '')
  return lines.join('\n')
}

/* ---------- main ---------- */

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  const only = arg('only')
  const viewportArg = arg('viewport') as Viewport | undefined
  const out = resolve(arg('out') ?? '.a11y')
  const failOn = (arg('fail-on') ?? 'serious') as ImpactValue
  if (!IMPACTS.includes(failOn)) throw new Error(`--fail-on must be one of ${IMPACTS.join(', ')}`)

  const scenarios = SCENARIOS.filter(scenario => !only || scenario.name.includes(only))
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') })
  const runs: Run[] = []
  try {
    const queue = scenarios.flatMap(scenario =>
      scenario.viewports.filter(v => !viewportArg || v === viewportArg).map(viewport => ({ scenario, viewport })))
    const results: Run[][] = queue.map(() => [])
    let next = 0
    await Promise.all(Array.from({ length: Number(arg('jobs') ?? 6) }, async () => {
      while (next < queue.length) {
        const index = next++
        const { scenario, viewport } = queue[index]!
        const result = await runScenario(browser, scenario, viewport)
        for (const run of result) {
          const status = run.setupError ? `SETUP FAILED: ${run.setupError}` : `${run.results!.violations.length} rules violated`
          console.log(`${run.scenario.padEnd(34)} ${run.viewport.padEnd(8)} ${run.scope === 'page' ? '' : 'sheet  '}${status}`)
        }
        results[index] = result
      }
    }))
    runs.push(...results.flat())
  } finally {
    await browser.close()
  }

  mkdirSync(out, { recursive: true })
  writeFileSync(`${out}/report.json`, JSON.stringify(runs, null, 2))
  writeFileSync(`${out}/report.md`, report(runs))

  const rules = summarise(runs, 'violations')
  console.log('')
  for (const impact of IMPACTS) {
    const hit = rules.filter(rule => rule.impact === impact)
    if (hit.length) console.log(`${impact.padEnd(9)} ${hit.map(rule => `${rule.id}(${rule.nodes})`).join(', ')}`)
  }
  const apca = apcaFailures(runs).failures
  if (apca.length) console.log(`apca      ${apca.length} elements under their floor (worst: ${apca[0]!.element} ${apca[0]!.px}px/${apca[0]!.weight}, Lc ${apca[0]!.lc.toFixed(1)} of ${apca[0]!.need})`)
  const setupFailures = runs.filter(run => run.setupError).length
  if (setupFailures) console.log(`${setupFailures} run(s) failed to open`)
  console.log(`report: ${out}/report.md`)

  const blocking = rules.filter(rule => IMPACTS.indexOf(rule.impact) <= IMPACTS.indexOf(failOn))
  if (blocking.length || setupFailures || (process.argv.includes('--apca-fail') && apca.length)) process.exit(1)
}

void main()
