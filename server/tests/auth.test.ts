import { describe, expect, test } from 'bun:test'
import { PASSWORD_REGEX } from '../modules/users/users.routes'

describe('change-password validation (PASSWORD_REGEX)', () => {
  test('accepts a strong password', () => {
    expect(PASSWORD_REGEX.test('NewPassw0rd!')).toBe(true)
    expect(PASSWORD_REGEX.test('S3cure!pass')).toBe(true)
    expect(PASSWORD_REGEX.test('abcDEF1!')).toBe(true)
  })

  test('rejects passwords shorter than 8 characters', () => {
    expect(PASSWORD_REGEX.test('Ab1!xyz')).toBe(false)
  })

  test('rejects passwords missing any complexity requirement', () => {
    expect(PASSWORD_REGEX.test('lowercaseonly1!')).toBe(false) // no uppercase
    expect(PASSWORD_REGEX.test('UPPERCASEONLY1!')).toBe(false) // no lowercase
    expect(PASSWORD_REGEX.test('NoDigits!')).toBe(false) // no digit
    expect(PASSWORD_REGEX.test('NoSpecial1A')).toBe(false) // no special
  })
})
