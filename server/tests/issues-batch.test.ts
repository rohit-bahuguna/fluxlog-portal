import { describe, expect, mock, spyOn, test } from 'bun:test'

// P5: bound the fake ClickHouse groups below so the historical scan fits one chunk.
const clickhouseQuery = mock(async (opts: any) => {
  const q: string = opts.query
  let rows: any[] = []
  if (q.includes('multiIf(error_message')) {
    rows = [
      { tenant_id: 'acme', err_key: 'err-a', target_url: '/a', err_msg: 'boom', err_stack: '', ev_type: 'error', h_status: 500, sess_id: 's1', max_ts: '2026-08-16 10:00:00.000', occurrences: 5 },
      { tenant_id: 'acme', err_key: 'err-b', target_url: '/b', err_msg: 'boom2', err_stack: '', ev_type: 'error', h_status: 500, sess_id: 's2', max_ts: '2026-08-16 11:00:00.000', occurrences: 5 },
      { tenant_id: 'acme', err_key: 'err-c', target_url: '/c', err_msg: 'boom3', err_stack: '', ev_type: 'error', h_status: 500, sess_id: 's3', max_ts: '2026-08-16 12:00:00.000', occurrences: 5 },
    ]
  } else if (q.includes('memory_leak_warning')) {
    rows = []
  } else if (q.includes('ui_freeze')) {
    rows = []
  }
  return { json: async () => rows }
})

mock.module('../db/clickhouse', () => ({ default: { query: clickhouseQuery } }))

const { IssuesService, runInBatches } = await import('../modules/issues/issues.service')

describe('runInBatches (P5)', () => {
  test('runs every item in bounded concurrent waves', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const completed: number[] = []
    await runInBatches(Array.from({ length: 25 }, (_, i) => i), 10, async (n) => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 1))
      inFlight -= 1
      completed.push(n)
    })
    expect(completed).toHaveLength(25)
    expect(new Set(completed).size).toBe(25)
    expect(maxInFlight).toBeGreaterThan(1)
    expect(maxInFlight).toBeLessThanOrEqual(10)
  })

  test('empty input performs no work', async () => {
    const fn = mock(async () => {})
    await runInBatches([], 10, fn)
    expect(fn).toHaveBeenCalledTimes(0)
  })
})

describe('evaluateBatchForIngest (P5)', () => {
  test('upserts each deduped group with bounded concurrency', async () => {
    const inputs: any[] = []
    let inFlight = 0
    let maxInFlight = 0
    const spy = spyOn(IssuesService, 'createOrIncrementIssue').mockImplementation(async (input: any): Promise<any> => {
      inputs.push(input)
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 1))
      inFlight -= 1
      return { action: 'CREATED' }
    })

    const rows = [
      ...Array.from({ length: 25 }, (_, i) => ({
        event_type: 'memory_leak_warning',
        tenant_id: 'acme',
        url: `/leak-${i}`,
        memory_mb: 500,
        session_id: 's1',
      })),
    ]

    await IssuesService.evaluateBatchForIngest(rows as any)

    expect(inputs).toHaveLength(25)
    expect(inputs.every((i) => i.event_type === 'memory_leak_warning' && i.severity === 'CRITICAL')).toBe(true)
    expect(maxInFlight).toBeGreaterThan(1)
    expect(maxInFlight).toBeLessThanOrEqual(10)
    spy.mockRestore()
  })

  test('keeps the >= 3 noise threshold for error groups', async () => {
    const spy = spyOn(IssuesService, 'createOrIncrementIssue').mockImplementation(
      async (): Promise<any> => ({ action: 'CREATED' })
    )

    const belowThreshold = [
      { event_type: 'error', tenant_id: 'acme', url: '/a', error_message: 'boom', http_status: 500 },
      { event_type: 'error', tenant_id: 'acme', url: '/a', error_message: 'boom', http_status: 500 },
    ]
    await IssuesService.evaluateBatchForIngest(belowThreshold as any)
    expect(spy).toHaveBeenCalledTimes(0)

    const atThreshold = [
      ...belowThreshold,
      { event_type: 'error', tenant_id: 'acme', url: '/a', error_message: 'boom', http_status: 500 },
    ]
    await IssuesService.evaluateBatchForIngest(atThreshold as any)
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  test('freeze groups require >= 1000ms duration', async () => {
    const spy = spyOn(IssuesService, 'createOrIncrementIssue').mockImplementation(
      async (): Promise<any> => ({ action: 'CREATED' })
    )

    await IssuesService.evaluateBatchForIngest([
      { event_type: 'ui_freeze', tenant_id: 'acme', url: '/x', duration_ms: 500 },
    ] as any)
    expect(spy).toHaveBeenCalledTimes(0)

    await IssuesService.evaluateBatchForIngest([
      { event_type: 'ui_freeze', tenant_id: 'acme', url: '/x', duration_ms: 1500 },
    ] as any)
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })
})

describe('syncHistoricalIssues (P5 preserves C8)', () => {
  test('stops at the first failing group and does not advance past it', async () => {
    spyOn(IssuesService as any, 'getDetectorWatermark').mockResolvedValue(null)
    let watermarkValue: Date | null = null
    let setWatermarkCalls = 0
    spyOn(IssuesService as any, 'setDetectorWatermark').mockImplementation(async (d: Date) => {
      watermarkValue = d
      setWatermarkCalls += 1
    })
    const upsert = spyOn(IssuesService, 'createOrIncrementIssue').mockImplementation(async (input: any): Promise<any> => {
      if (input.error_key === 'err-b') throw new Error('db down')
      return { action: 'CREATED' }
    })

    await IssuesService.syncHistoricalIssues()

    expect(upsert).toHaveBeenCalledTimes(3)
    expect(setWatermarkCalls).toBe(1)
    const expected = new Date('2026-08-16 10:00:00.000')
    expect(watermarkValue!.getTime()).toBe(expected.getTime())
  })

  test('advances the watermark past a fully successful pass', async () => {
    spyOn(IssuesService as any, 'getDetectorWatermark').mockResolvedValue(null)
    let watermarkValue: Date | null = null
    let setWatermarkCalls = 0
    spyOn(IssuesService as any, 'setDetectorWatermark').mockImplementation(async (d: Date) => {
      watermarkValue = d
      setWatermarkCalls += 1
    })
    spyOn(IssuesService, 'createOrIncrementIssue').mockImplementation(
      async (): Promise<any> => ({ action: 'CREATED' })
    )

    await IssuesService.syncHistoricalIssues()

    expect(setWatermarkCalls).toBe(1)
    const expected = new Date('2026-08-16 12:00:00.000')
    expect(watermarkValue!.getTime()).toBe(expected.getTime())
  })
})
