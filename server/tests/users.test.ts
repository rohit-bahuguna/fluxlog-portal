import { describe, expect, mock, test } from 'bun:test'

mock.module('../db/mysql', () => ({
  default: {
    query: async () => [{ insertId: 99 }],
  },
}))

const { UsersService } = await import('../modules/users/users.service')

describe('createUser response (S8)', () => {
  test('does not return the plaintext default password', async () => {
    const created = await UsersService.createUser('dev@example.com', 'DEVELOPER', 1, ['view_overview'])
    expect(created).not.toHaveProperty('defaultPassword')
    expect(created).toMatchObject({
      id: 99,
      email: 'dev@example.com',
      role: 'DEVELOPER',
      permissions: ['view_overview'],
      mustChangePassword: true,
    })
  })
})
