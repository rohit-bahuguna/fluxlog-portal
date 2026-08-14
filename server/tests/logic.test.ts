import { describe, expect, test } from 'bun:test'
import { resolveTenant } from '../middleware/rbac.middleware'
import { resolveClientKey } from '../middleware/rate-limit'
import { isCriticalEvent } from '../modules/issues/issues.service'
import { generateToken, verifyToken, type UserPayload } from '../middleware/auth.middleware'

const admin = { id: 1, email: 'a@x.io', role: 'ADMIN' as const, permissions: [] }
const devScoped = { id: 2, email: 'd@x.io', role: 'DEVELOPER' as const, permissions: [], tenantId: 'acme' }
const devUnscoped = { id: 3, email: 'd2@x.io', role: 'DEVELOPER' as const, permissions: [] }

describe('resolveTenant (S1)', () => {
  test('ADMIN may request any tenant or none (all)', () => {
    expect(resolveTenant(admin, 'acme')).toBe('acme')
    expect(resolveTenant(admin, undefined)).toBeUndefined()
    expect(resolveTenant(admin, '')).toBeUndefined()
  })

  test('non-admin is hard-scoped to their own tenant', () => {
    expect(resolveTenant(devScoped, 'other')).toBe('acme')
    expect(resolveTenant(devScoped, undefined)).toBe('acme')
  })

  test('non-admin with no tenant fails closed (no cross-tenant read)', () => {
    expect(resolveTenant(devUnscoped, 'other')).toBeUndefined()
  })

  test('null user resolves to no tenant', () => {
    expect(resolveTenant(null, 'acme')).toBeUndefined()
  })
})

describe('resolveClientKey (S3)', () => {
  const req = (headers: Record<string, string>) =>
    new Request('http://localhost:4000/api/v1/x', { headers })

  test('trusts cf-connecting-ip first', () => {
    expect(resolveClientKey(req({ 'cf-connecting-ip': '203.0.113.9' }))).toBe('203.0.113.9')
  })

  test('falls back to x-real-ip', () => {
    expect(resolveClientKey(req({ 'x-real-ip': '198.51.100.4' }))).toBe('198.51.100.4')
  })

  test('uses the RIGHTMOST x-forwarded-for value (proxy-appended, not forgeable first)', () => {
    // A direct attacker can only set the left values; the trusted proxy appends
    // the real client on the right.
    expect(resolveClientKey(req({ 'x-forwarded-for': '1.2.3.4, 203.0.113.9' }))).toBe('203.0.113.9')
  })

  test('never falls back to a shared unknown bucket', () => {
    expect(resolveClientKey(req({}))).toBe('local')
  })
})

describe('isCriticalEvent (C13)', () => {
  test('HTTP 500 is critical', () => {
    expect(isCriticalEvent(500, '')).toBe(true)
  })

  test('TypeError / Uncaught messages are critical', () => {
    expect(isCriticalEvent(200, 'TypeError: x')).toBe(true)
    expect(isCriticalEvent(200, 'Uncaught ReferenceError')).toBe(true)
  })

  test('non-500, non-TypeError events are not critical', () => {
    expect(isCriticalEvent(503, 'boom')).toBe(false)
    expect(isCriticalEvent(200, 'ok')).toBe(false)
  })
})

describe('JWT round-trip (S4 ver claim)', () => {
  test('generated token verifies back to the payload', () => {
    const payload: UserPayload = { id: 7, email: 'x@x.io', role: 'TESTER', permissions: [], ver: 3, tenantId: 'acme' }
    const token = generateToken(payload)
    const decoded = verifyToken(token)
    expect(decoded).not.toBeNull()
    expect(decoded!.id).toBe(7)
    expect(decoded!.ver).toBe(3)
    expect(decoded!.tenantId).toBe('acme')
  })

  test('a tampered token fails verification', () => {
    const token = generateToken({ id: 1, email: 'a@x.io', role: 'ADMIN', permissions: [] })
    const tampered = token.slice(0, -3) + 'abc'
    expect(verifyToken(tampered)).toBeNull()
  })
})
