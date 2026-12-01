import type { PublishedDate, PublishedWorkEntry, WorkEntry } from '../types.ts'

/**
 * Dates for the work timeline. Runs at build time (see publish.ts).
 *
 * Entries are ordered newest first: incoming, then ongoing, then past, and
 * within each group by start date. Entries that start in the same month keep
 * the order they're listed in, because Array.prototype.sort is stable.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DATE = /^(\d{4})(?:-(0[1-9]|1[0-2]))?$/

export type EndStatus = 'present' | 'incoming'

interface Month {
  year: number
  /** 1-12, or 0 when only the year is known. */
  month: number
}

function parseMonth(value: string): Month | null {
  const match = DATE.exec(value.trim())
  return match ? { year: Number(match[1]), month: match[2] ? Number(match[2]) : 0 } : null
}

/** A year without a month sorts as January of that year. */
const startKey = (m: Month) => m.year * 12 + Math.max(m.month, 1) - 1
/** ...and as December when it is an end date. */
const endKey = (m: Month) => m.year * 12 + (m.month || 12) - 1

const toPublished = (m: Month): PublishedDate => ({
  iso: m.month ? `${m.year}-${String(m.month).padStart(2, '0')}` : String(m.year),
  text: m.month ? `${MONTHS[m.month - 1]} ${m.year}` : String(m.year),
})

const STATUS_TEXT: Record<EndStatus, string> = { present: 'Present', incoming: 'Incoming' }

export interface Period {
  start: Month
  end: Month | EndStatus | null
}

/** Validates an entry's dates. Throws with a message that names the entry and the fix. */
export function parsePeriod(entry: Pick<WorkEntry, 'id' | 'start' | 'end'>): Period {
  const where = `work entry "${entry.id}" in src/content.ts`
  const start = parseMonth(entry.start ?? '')
  if (!start) {
    throw new Error(`${where}: start "${entry.start ?? ''}" should look like '2026-08' (year and month) or '2026'.`)
  }
  const rawEnd = entry.end?.trim().toLowerCase()
  if (!rawEnd) return { start, end: null }
  if (rawEnd === 'present' || rawEnd === 'incoming') return { start, end: rawEnd }
  const end = parseMonth(rawEnd)
  if (!end) {
    throw new Error(`${where}: end "${entry.end}" should be 'present', 'incoming', a date like '2026-08', or left out.`)
  }
  if (endKey(end) < startKey(start)) {
    throw new Error(`${where}: end "${entry.end}" is before start "${entry.start}".`)
  }
  return { start, end }
}

/** The dates as shown: a one-off (or an end equal to the start) shows a single date. */
export function publishPeriod(period: Period): PublishedWorkEntry['period'] {
  const { start, end } = period
  const from = toPublished(start)
  if (end === 'present' || end === 'incoming') return { start: from, end: { iso: null, text: STATUS_TEXT[end] }, status: end }
  if (end === null || (end.year === start.year && end.month === start.month)) return { start: from, end: null, status: null }
  return { start: from, end: toPublished(end), status: null }
}

const groupRank = (end: Period['end']) => (end === 'incoming' ? 2 : end === 'present' ? 1 : 0)

/** Newest first (see the note at the top). Returns a new array; the input order breaks ties. */
export function sortByPeriod<T>(items: T[], periodOf: (item: T) => Period): T[] {
  const keyed = items.map((item) => ({ item, period: periodOf(item) }))
  keyed.sort((a, b) => groupRank(b.period.end) - groupRank(a.period.end) || startKey(b.period.start) - startKey(a.period.start))
  return keyed.map((k) => k.item)
}
