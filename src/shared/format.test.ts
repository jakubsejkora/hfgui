import { describe, expect, it } from 'vitest'
import { formatBytes, formatCount, formatEta, relativeTime, timeAgo } from './format'

describe('formatBytes', () => {
  it('formats across units', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1023)).toBe('1023 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(4.4 * 1024 ** 3)).toBe('4.4 GB')
    expect(formatBytes(230 * 1024 ** 3)).toBe('230 GB')
  })

  it('never shows 1024 of a unit', () => {
    expect(formatBytes(1024 * 1024 - 1)).toBe('1.0 MB')
    expect(formatBytes(1023.6)).toBe('1.0 KB')
    expect(formatBytes(1023 * 1024)).toBe('1023 KB')
  })

  it('handles null/invalid', () => {
    expect(formatBytes(null)).toBe('—')
    expect(formatBytes(-5)).toBe('—')
  })
})

describe('formatCount', () => {
  it('abbreviates thousands and millions', () => {
    expect(formatCount(950)).toBe('950')
    expect(formatCount(1234)).toBe('1.2k')
    expect(formatCount(45600)).toBe('46k')
    expect(formatCount(2_300_000)).toBe('2.3M')
  })

  it('moves to the next unit instead of rounding up to 1000', () => {
    expect(formatCount(999_499)).toBe('999k')
    expect(formatCount(999_999)).toBe('1.0M')
    expect(formatCount(9_999)).toBe('10k')
    expect(formatCount(9_999_999)).toBe('10M')
    expect(formatCount(999_999_999)).toBe('1.0B')
  })
})

describe('formatEta', () => {
  it('formats durations', () => {
    expect(formatEta(30)).toBe('30s')
    expect(formatEta(90)).toBe('1m 30s')
    expect(formatEta(3700)).toBe('1h 1m')
    expect(formatEta(null)).toBe('—')
  })

  it('never shows 60 seconds', () => {
    expect(formatEta(119.4)).toBe('2m 0s')
    expect(formatEta(59.2)).toBe('1m 0s')
    expect(formatEta(3599.5)).toBe('1h 0m')
  })
})

describe('timeAgo', () => {
  const now = Date.parse('2026-07-16T12:00:00Z')
  it('has minute granularity for recent app events', () => {
    expect(timeAgo(now - 10_000, now)).toBe('just now')
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5m ago')
    expect(timeAgo(now - 3 * 3600_000, now)).toBe('3h ago')
    expect(timeAgo(now - 30 * 3600_000, now)).toBe('yesterday')
    expect(timeAgo(now - 5 * 86400_000, now)).toBe('5d ago')
    expect(timeAgo(null, now)).toBe('—')
  })

  it('goes from 59m straight to 1h', () => {
    expect(timeAgo(now - 3590_000, now)).toBe('59m ago')
    expect(timeAgo(now - 3600_000, now)).toBe('1h ago')
  })
})

describe('relativeTime', () => {
  const now = Date.parse('2026-07-16T12:00:00Z')
  it('buckets correctly', () => {
    expect(relativeTime('2026-07-16T11:30:00Z', now)).toBe('just now')
    expect(relativeTime('2026-07-16T04:00:00Z', now)).toBe('8h ago')
    expect(relativeTime('2026-07-10T12:00:00Z', now)).toBe('6d ago')
    expect(relativeTime('2026-03-16T12:00:00Z', now)).toBe('4mo ago')
    expect(relativeTime('2024-07-16T12:00:00Z', now)).toBe('2y ago')
  })
})
