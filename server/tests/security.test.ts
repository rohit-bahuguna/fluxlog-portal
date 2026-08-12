import { describe, expect, test } from 'bun:test'
import { isOriginAllowed } from '../middleware/telemetry-security'
import { buildDiagnosticsRows, MAX_EVENTS_PER_SYNC } from '../modules/ingest/ingest.service'
import { createRateLimiter, isJsonContentType } from '../middleware/rate-limit'

describe('telemetry origin matching (isOriginAllowed)', () => {
  test('wildcard allows any origin', () => {
    expect(isOriginAllowed('https://evil.com', '*')).toBe(true)
  })

  test('exact origin match (case-insensitive, protocol included)', () => {
    expect(isOriginAllowed('https://app.example.com', 'https://app.example.com')).toBe(true)
    expect(isOriginAllowed('https://APP.EXAMPLE.COM', 'https://app.example.com')).toBe(true)
    expect(isOriginAllowed('http://app.example.com', 'https://app.example.com')).toBe(false)
    expect(isOriginAllowed('https://other.com', 'https://app.example.com')).toBe(false)
  })

  test('wildcard subdomain never matches the bare domain', () => {
    expect(isOriginAllowed('https://app.example.com', '*.example.com')).toBe(true)
    expect(isOriginAllowed('https://deep.app.example.com', '*.example.com')).toBe(true)
    // the classic bypass — must NOT match
    expect(isOriginAllowed('https://badexample.com', '*.example.com')).toBe(false)
    expect(isOriginAllowed('https://example.com', '*.example.com')).toBe(false)
    expect(isOriginAllowed('https://attacker.example.com.evil.com', '*.example.com')).toBe(false)
  })

  test('malformed origin fails closed', () => {
    expect(isOriginAllowed('not-a-url', 'https://app.example.com')).toBe(false)
    expect(isOriginAllowed('', 'https://app.example.com')).toBe(false)
  })
})

describe('diagnostic payload mapping (buildDiagnosticsRows)', () => {
  const basePayload = {
    metadata: { tenantId: 'acme', userAgent: 'Chrome', trigger: 'sync' },
    timeline: [
      { type: 'error', time: '2026-08-12T10:00:00.000Z', message: 'TypeError: x', stack: 'at f (a.js:1)' },
      { type: 'click', time: 'not-a-date', element: '#btn', url: '/dashboard' },
    ],
  }

  test('maps fields and keeps explicit error events as error', () => {
    const rows = buildDiagnosticsRows(basePayload)
    expect(rows).toHaveLength(2)
    const first = rows[0]!
    const second = rows[1]!
    expect(first).toMatchObject({
      event_type: 'error',
      error_message: 'TypeError: x',
      error_stack: 'at f (a.js:1)',
      tenant_id: 'acme',
      sync_trigger: 'sync',
    })
    expect(first.timestamp).toBe('2026-08-12 10:00:00.000')
    expect(second.event_type).toBe('click')
  })

  test('malformed date falls back to now instead of killing the batch', () => {
    const rows = buildDiagnosticsRows(basePayload)
    const fallback = new Date(rows[1]!.timestamp.replace(' ', 'T') + 'Z')
    expect(isNaN(fallback.getTime())).toBe(false)
  })

  test('status >= 400 promotes the event to network_error', () => {
    const rows = buildDiagnosticsRows({
      metadata: { tenantId: 'acme' },
      timeline: [{ type: 'navigation', status: 503, url: '/api/orders' }],
    })
    expect(rows[0]!.event_type).toBe('network_error')
    expect(rows[0]!.http_status).toBe(503)
  })

  test('caps payloads at MAX_EVENTS_PER_SYNC', () => {
    const timeline = Array.from({ length: MAX_EVENTS_PER_SYNC + 500 }, () => ({ type: 'click' }))
    const rows = buildDiagnosticsRows({ metadata: {}, timeline })
    expect(rows).toHaveLength(MAX_EVENTS_PER_SYNC)
  })

  test('empty or missing timeline returns empty array', () => {
    expect(buildDiagnosticsRows({ metadata: {} } as any)).toHaveLength(0)
    expect(buildDiagnosticsRows({ metadata: {}, timeline: [] })).toHaveLength(0)
  })
})

describe('rate limiter', () => {
  test('allows up to max requests per window, then blocks', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3 })
    const makeReq = () => new Request('http://localhost:4000/api/v1/ingest', {
      headers: { 'x-forwarded-for': '203.0.113.7' },
    })

    expect(limiter(makeReq())).toBe(true)
    expect(limiter(makeReq())).toBe(true)
    expect(limiter(makeReq())).toBe(true)
    expect(limiter(makeReq())).toBe(false)
    // different client is unaffected
    const otherReq = new Request('http://localhost:4000', {
      headers: { 'x-forwarded-for': '198.51.100.9' },
    })
    expect(limiter(otherReq)).toBe(true)
  })

  test('window resets the counter', () => {
    const limiter = createRateLimiter({ windowMs: 10, max: 1 })
    const req = () => new Request('http://localhost:4000', {
      headers: { 'x-forwarded-for': '192.0.2.5' },
    })
    expect(limiter(req())).toBe(true)
    expect(limiter(req())).toBe(false)
    return new Promise((resolve) =>
      setTimeout(() => {
        expect(limiter(req())).toBe(true)
        resolve(null)
      }, 20)
    )
  })

  test('isJsonContentType rejects non-JSON bodies', () => {
    expect(isJsonContentType(new Request('http://x', { headers: { 'content-type': 'text/plain' } }))).toBe(false)
    expect(isJsonContentType(new Request('http://x', { method: 'POST' }))).toBe(false)
    expect(
      isJsonContentType(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' } }))
    ).toBe(true)
  })
})
