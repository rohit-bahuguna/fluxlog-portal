import { describe, expect, test, beforeAll, mock } from 'bun:test'
import { Value } from '@sinclair/typebox/value'

describe('S13: action-log ingest payload validation', () => {
  let actionSchema: any
  let IngestService: any
  let checkActionPayloadSize: any
  let MAX_ACTION_PAYLOAD_BYTES: any
  const capturedInserts: any[] = []

  beforeAll(async () => {
    mock.module('../db/clickhouse', () => ({
      default: {
        insert: async (args: any) => {
          capturedInserts.push(args)
        },
      },
    }))
    const routes = await import('../modules/ingest/ingest.routes')
    const service = await import('../modules/ingest/ingest.service')
    actionSchema = routes.actionSchema
    IngestService = service.IngestService
    checkActionPayloadSize = service.checkActionPayloadSize
    MAX_ACTION_PAYLOAD_BYTES = service.MAX_ACTION_PAYLOAD_BYTES
  })

  const baseAction = {
    userId: 'u1',
    action: 'login',
    module: 'auth',
    entity: 'user',
    entityId: '42',
  }

  test('actionSchema accepts a structured, bounded payload', () => {
    expect(
      Value.Check(actionSchema, {
        ...baseAction,
        payload: {
          result: 'ok',
          tries: 3,
          approved: true,
          note: null,
          tags: ['a', 'b'],
          codes: [1, 2],
          flags: [true, false],
        },
      })
    ).toBe(true)
    // payload is optional — omitted is fine too
    expect(Value.Check(actionSchema, baseAction)).toBe(true)
    expect(Value.Check(actionSchema, { ...baseAction, payload: {} })).toBe(true)
  })

  test('actionSchema rejects odd/unbounded payload shapes', () => {
    expect(Value.Check(actionSchema, { ...baseAction, payload: { nested: { deep: true } } })).toBe(false)
    expect(Value.Check(actionSchema, { ...baseAction, payload: ['not', 'an', 'object'] })).toBe(false)
    expect(Value.Check(actionSchema, { ...baseAction, payload: 'just a string' })).toBe(false)
    expect(Value.Check(actionSchema, { ...baseAction, payload: 42 })).toBe(false)
    expect(Value.Check(actionSchema, { ...baseAction, payload: { fn: () => 1 } })).toBe(false)
    expect(Value.Check(actionSchema, { ...baseAction, payload: { nested: [{ a: 1 }] } })).toBe(false)
  })

  test('ingestAction succeeds with a valid structured payload and serializes it', async () => {
    const before = capturedInserts.length
    const result = await IngestService.ingestAction(
      {
        ...baseAction,
        payload: { ok: true, tries: 3, tags: ['a'] },
      },
      'acme'
    )
    expect(result).toEqual({ success: true })
    const insert = capturedInserts[capturedInserts.length - 1]
    expect(insert).toBeDefined()
    expect(insert.table).toBe('action_logs')
    expect(insert.values).toHaveLength(1)
    expect(insert.values[0].tenant_id).toBe('acme')
    expect(JSON.parse(insert.values[0].payload)).toEqual({ ok: true, tries: 3, tags: ['a'] })
    expect(capturedInserts.length).toBe(before + 1)
  })

  test('checkActionPayloadSize allows small/absent payloads and rejects oversized ones', () => {
    expect(checkActionPayloadSize(undefined)).toBeNull()
    expect(checkActionPayloadSize(null)).toBeNull()
    expect(checkActionPayloadSize({ a: 'x' })).toBeNull()
    expect(checkActionPayloadSize({})).toBeNull()

    const oversized = { data: 'x'.repeat(MAX_ACTION_PAYLOAD_BYTES + 1) }
    const error = checkActionPayloadSize(oversized)
    expect(error).toContain('exceeds')
    expect(error).toContain(String(MAX_ACTION_PAYLOAD_BYTES))

    // exactly at the limit is still allowed
    const atLimit = { data: 'x'.repeat(MAX_ACTION_PAYLOAD_BYTES - 32) }
    expect(checkActionPayloadSize(atLimit)).toBeNull()
  })
})
