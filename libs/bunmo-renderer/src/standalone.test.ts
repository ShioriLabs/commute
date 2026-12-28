import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

const files = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
const read = (file: string) => readFileSync(path.join(import.meta.dirname, file), 'utf8')
const imports = (file: string) => [...read(file).matchAll(/(?:from|import\()\s*'([^']+)'/g)].map(m => m[1])

it('only uses its own files and three packages', () => {
  const outside = files.flatMap(imports).filter(i => !i.startsWith('.'))
  expect([...new Set(outside)].sort()).toEqual(['earcut', 'opentype.js', 'twgl.js'])
  for (const file of files) for (const i of imports(file)) if (i.startsWith('.')) expect(path.join(path.dirname(file), i)).not.toMatch(/^\.\./)
})

it('shows a map without the export code', () => {
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const i of imports(file)) if (i.startsWith('.') && files.includes(`${path.join(path.dirname(file), i)}.ts`)) visit(`${path.join(path.dirname(file), i)}.ts`)
  }
  visit('index.ts')
  expect(seen).toContain('gl/renderer.ts')
  expect([...seen].filter(f => /^(export|examples)|^editor/.test(f))).toEqual([])
})
