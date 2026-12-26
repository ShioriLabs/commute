import * as fs from 'node:fs'

// Copy `shape_dist_traveled` from the previous GTFS feed, since the 2026-07-24 one ships it empty.
// Run `pnpm --filter api graft:shape-dist` before the topology and edge generators. Delete once the
// feed has it again.

const FEED = `${__dirname}/file_gtfs/stop_times.txt`
const PREV = `${__dirname}/file_gtfs.prev/stop_times.txt`

function splitCSV(text: string): { header: string[], rows: string[][] } {
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n')
  return {
    header: lines[0]!.split(','),
    rows: lines.slice(1).map(l => l.split(','))
  }
}

if (!fs.existsSync(PREV)) {
  console.error(`No previous feed at ${PREV} — nothing to graft from.`)
  process.exit(1)
}

const prev = splitCSV(fs.readFileSync(PREV, 'utf-8'))
const pIdx = {
  trip: prev.header.indexOf('trip_id'),
  seq: prev.header.indexOf('stop_sequence'),
  stop: prev.header.indexOf('stop_id'),
  dist: prev.header.indexOf('shape_dist_traveled')
}

const known = new Map<string, string>()
for (const r of prev.rows) {
  const d = (r[pIdx.dist] ?? '').trim()
  if (d !== '') known.set(`${r[pIdx.trip]}\t${r[pIdx.seq]}\t${r[pIdx.stop]}`, d)
}

const feed = splitCSV(fs.readFileSync(FEED, 'utf-8'))
const fIdx = {
  trip: feed.header.indexOf('trip_id'),
  seq: feed.header.indexOf('stop_sequence'),
  stop: feed.header.indexOf('stop_id'),
  dist: feed.header.indexOf('shape_dist_traveled')
}
if (Object.values(fIdx).some(i => i < 0)) throw new Error('current feed is missing an expected column')

/** The export is fixed; this script is obsolete. */
const alreadyFilled = feed.rows.filter(r => (r[fIdx.dist] ?? '').trim() !== '').length
if (alreadyFilled > 0) {
  console.log(`shape_dist_traveled already populated on ${alreadyFilled} rows — leaving the feed untouched.`)
  console.log('If upstream has fixed the column, delete this script and its package.json entry.')
  process.exit(0)
}

let grafted = 0
for (const r of feed.rows) {
  const d = known.get(`${r[fIdx.trip]}\t${r[fIdx.seq]}\t${r[fIdx.stop]}`)
  if (d !== undefined) {
    r[fIdx.dist] = d
    grafted++
  }
}

fs.writeFileSync(FEED, `${feed.header.join(',')}\n${feed.rows.map(r => r.join(',')).join('\n')}\n`)

const pct = (100 * grafted / feed.rows.length).toFixed(1)
console.log(`Grafted shape_dist_traveled onto ${grafted}/${feed.rows.length} rows (${pct}%).`)
console.log(`  ${feed.rows.length - grafted} rows left empty — rerouted or new trips, which fall back to haversine.`)
