import type { PublishedDate, PublishedWorkEntry } from '../types.ts'

function DateText({ date }: { date: PublishedDate }) {
  return date.iso ? <time dateTime={date.iso}>{date.text}</time> : <span>{date.text}</span>
}

/** "Aug 2026 – Present", read aloud as "Aug 2026 to Present". */
export function Period({ period, className }: { period: PublishedWorkEntry['period']; className: string }) {
  const { start, end, status } = period
  return (
    <p className={className}>
      <DateText date={start} />
      {end && (
        <>
          <span aria-hidden="true"> – </span>
          <span className="sr-only">{status === 'incoming' ? ', ' : ' to '}</span>
          <DateText date={end} />
        </>
      )}
    </p>
  )
}
