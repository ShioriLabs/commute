import * as fs from 'node:fs'
import * as path from 'node:path'
import { LINES } from './lines'

// Generate the LRT Jabodebek timetables from ./timetables/`<STATION>_<LINE>_<DEST>_<DAY>.csv` into
// db/scripts. `<DAY>` is required, so a weekend file can't wipe weekday rows. See
// ./timetables/README.md.

const INPUT_DIR = path.join(__dirname, 'timetables')
const OUTPUT_DIR = path.resolve(__dirname, '../../db/scripts')

/** The terminus's sponsored name. Keep in step with lrtjbdb_stations_insert.sql. */
export const DEST_BOUND_FOR: Record<string, string> = {
  DKA: 'Dukuh Atas Bank Syariah Indonesia',
  JTM: 'Jatimulya',
  HAR: 'Harjamukti'
}

const LINE_CODES = new Set<string>(LINES.map(line => line.lineCode))

/** Day types a poster covers. There is one weekend board. */
export const DAY_MASKS: Record<string, number> = { WD: 0b100, WE: 0b011 }

export interface TimetableFileKey {
  station: string
  line: string
  dest: string
  day: string
}

export function parseTimetableFilename(basename: string): TimetableFileKey | { error: string } {
  const match = basename.match(/^([A-Z0-9]{2,4})_([A-Z]{2})_([A-Z]{3})_([A-Z]{2})\.csv$/)
  if (!match?.[1] || !match[2] || !match[3] || !match[4]) {
    return { error: `"${basename}" does not match <STATION>_<LINE>_<DEST>_<DAY>.csv` }
  }

  const [, station, line, dest, day] = match
  if (!DAY_MASKS[day]) {
    return { error: `"${basename}" has unknown day "${day}" (expected ${Object.keys(DAY_MASKS).join('/')})` }
  }
  if (!LINE_CODES.has(line)) {
    return { error: `"${basename}" has unknown line code "${line}" (expected ${[...LINE_CODES].join('/')})` }
  }
  if (!DEST_BOUND_FOR[dest]) {
    return { error: `"${basename}" has unknown destination "${dest}" (expected ${Object.keys(DEST_BOUND_FOR).join('/')})` }
  }
  if (station === dest) {
    return { error: `"${basename}" departs from its own destination` }
  }
  if (TRIP_NUMBER_BASE[`${line}_${dest}`] === undefined) {
    return { error: `"${basename}" pairs line ${line} with destination ${dest}, which is not a service pattern (expected ${Object.keys(TRIP_NUMBER_BASE).join('/')})` }
  }

  return { station, line, dest, day }
}

/** Always zero-pad: timetables sort as text. */
export function normalizeTime(raw: string): string | null {
  const match = raw.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
  if (!match?.[1] || !match[2]) return null
  return `${match[1].padStart(2, '0')}:${match[2]}:00`
}

/**
 * First trip number per direction, following CSV line order: even towards Dukuh Atas, odd away;
 * 1000s for Bekasi, 2000s for Cibubur.
 */
export const TRIP_NUMBER_BASE: Record<string, number> = {
  BK_DKA: 1000,
  BK_JTM: 1001,
  CB_DKA: 2000,
  CB_HAR: 2001
}

export function buildTimetableSQL(station: string, line: string, dest: string, day: string, times: string[]): string {
  const stationId = `LRTJBDB-${station}`
  const boundFor = DEST_BOUND_FOR[dest]
  const tripNumberBase = TRIP_NUMBER_BASE[`${line}_${dest}`]
  const dayMask = DAY_MASKS[day]

  const rows = times.map((time, index) => {
    const id = `${stationId}-${line}-${day}-${index + 1}-${dest}`
    const tripNumber = `LRTJBDB-${tripNumberBase! + index * 2}`
    return `('${id}', '${stationId}', '${tripNumber}', '${time}', '${time}', '${boundFor}', '${line}', ${dayMask}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
  })

  // Clear only this file's rows, by id pattern. Sponsors change boundFor, so don't match on it.
  const clearStatement = `DELETE FROM schedules WHERE id LIKE '${stationId}-${line}-${day}-%-${dest}';\n`
  const insertStatement = 'INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask, createdAt, updatedAt) VALUES\n'
  const switchTimetableSynced = `UPDATE stations SET timetableSynced = 1 WHERE id = '${stationId}';\n`
  return clearStatement + insertStatement + rows.join(',\n') + ';\n\n' + switchTimetableSynced
}

function expectedCombos(): Set<string> {
  const combos = new Set<string>()
  for (const file of fs.readdirSync(OUTPUT_DIR)) {
    const match = file.match(/^lrtjbdb_([A-Z0-9]{2,4})_([A-Z]{2})_([A-Z]{3})_([A-Z]{2})_timetable\.sql$/)
    if (match) combos.add(`${match[1]}_${match[2]}_${match[3]}_${match[4]}`)
  }
  return combos
}

function main() {
  if (!fs.existsSync(INPUT_DIR)) {
    console.error(`Input directory not found: ${INPUT_DIR}`)
    console.error('Create it and add <STATION>_<LINE>_<DEST>_<DAY>.csv files (one HH:MM departure per line).')
    process.exit(1)
  }

  const csvFiles = fs.readdirSync(INPUT_DIR).filter(file => file.endsWith('.csv'))
  if (csvFiles.length === 0) {
    console.error(`No CSV files in ${INPUT_DIR}. Expected <STATION>_<LINE>_<DEST>_<DAY>.csv, e.g. SET_BK_JTM_WD.csv.`)
    process.exit(1)
  }

  const errors: string[] = []
  const written: string[] = []
  const transcribed = new Set<string>()
  const parsedFiles: { key: TimetableFileKey, times: string[] }[] = []

  for (const file of csvFiles.sort()) {
    const key = parseTimetableFilename(file)
    if ('error' in key) {
      errors.push(key.error)
      continue
    }

    const lines = fs.readFileSync(path.join(INPUT_DIR, file), 'utf8').split(/\r?\n/)
    const times: string[] = []
    let fileHasErrors = false
    for (const [index, line] of lines.entries()) {
      if (!line.trim()) continue
      const time = normalizeTime(line)
      if (!time) {
        errors.push(`${file}:${index + 1} invalid time "${line.trim()}" (expected H:MM or HH:MM)`)
        fileHasErrors = true
        continue
      }
      if (times.length > 0 && time <= times[times.length - 1]!) {
        console.warn(`${file}:${index + 1} time ${time} is not after the previous departure`)
      }
      times.push(time)
    }

    if (fileHasErrors) continue
    if (times.length === 0) {
      errors.push(`${file} contains no departures`)
      continue
    }

    parsedFiles.push({ key, times })
  }

  // Trip numbers follow the CSV line, so refuse when stations disagree on the count.
  const countsByDirection = new Map<string, Set<number>>()
  for (const { key, times } of parsedFiles) {
    // Compare within a day type; weekend counts differ.
    const direction = `${key.line}_${key.dest}_${key.day}`
    const counts = countsByDirection.get(direction) ?? new Set()
    counts.add(times.length)
    countsByDirection.set(direction, counts)
  }
  for (const [direction, counts] of countsByDirection) {
    if (counts.size > 1) {
      errors.push(`${direction} CSVs disagree on departure count (${[...counts].sort().join(' vs ')}) — trip numbers cannot align by index`)
    }
  }

  if (!errors.some(error => error.includes('cannot align'))) {
    for (const { key, times } of parsedFiles) {
      const outputPath = path.join(OUTPUT_DIR, `lrtjbdb_${key.station}_${key.line}_${key.dest}_${key.day}_timetable.sql`)
      fs.writeFileSync(outputPath, buildTimetableSQL(key.station, key.line, key.dest, key.day, times))
      written.push(outputPath)
      transcribed.add(`${key.station}_${key.line}_${key.dest}_${key.day}`)
    }
  }

  for (const outputPath of written) {
    console.log(`Wrote ${outputPath}`)
  }

  const expected = expectedCombos()
  const missing = [...expected].filter(combo => !transcribed.has(combo)).sort()
  console.log(`\nTranscribed ${transcribed.size}/${expected.size} station/line/direction/day combos.`)
  // Report per day, to show what is left to transcribe.
  for (const day of Object.keys(DAY_MASKS)) {
    const done = [...transcribed].filter(combo => combo.endsWith(`_${day}`)).length
    console.log(`  ${day}: ${done}`)
  }
  if (missing.length > 0) {
    console.log(`Missing: ${missing.join(', ')}`)
  }

  if (errors.length > 0) {
    console.error(`\n${errors.length} error(s):`)
    for (const error of errors) {
      console.error(`  ${error}`)
    }
    process.exit(1)
  }
}

if (require.main === module) {
  main()
}
