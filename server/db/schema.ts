import { mysqlTable, int, varchar, text, mysqlEnum, tinyint, timestamp } from 'drizzle-orm/mysql-core'
import { relations } from 'drizzle-orm'

// 1. portal_clients
export const portalClients = mysqlTable('portal_clients', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  tenantId: varchar('tenant_id', { length: 100 }).unique().notNull(),
  apiKey: varchar('api_key', { length: 255 }).unique().notNull(),
  isActive: tinyint('is_active').default(1),
  allowedOrigins: text('allowed_origins'),
  createdAt: timestamp('created_at').defaultNow(),
})

// 2. portal_users
export const portalUsers = mysqlTable('portal_users', {
  id: int('id').autoincrement().primaryKey(),
  email: varchar('email', { length: 255 }).unique().notNull(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: mysqlEnum('role', ['ADMIN', 'DEVELOPER', 'TESTER']).notNull(),
  createdBy: int('created_by'),
  createdAt: timestamp('created_at').defaultNow(),
  isActive: tinyint('is_active').default(1),
  permissions: text('permissions'),
  // S1: per-user tenant scoping (NULL = all tenants, ADMIN-only)
  tenantId: varchar('tenant_id', { length: 100 }),
  // S4: bumped on role/permission/active/password changes to invalidate JWTs
  tokenVersion: int('token_version').default(0),
  // S8: force password change on first login
  mustChangePassword: tinyint('must_change_password').default(0),
})

// 3. issue_tickets
export const issueTickets = mysqlTable('issue_tickets', {
  id: int('id').autoincrement().primaryKey(),
  ticketKey: varchar('ticket_key', { length: 50 }).unique().notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  tenantId: varchar('tenant_id', { length: 100 }).notNull(),
  routeUrl: varchar('route_url', { length: 500 }),
  errorKey: varchar('error_key', { length: 255 }).notNull(),
  eventType: varchar('event_type', { length: 50 }).notNull(),
  severity: mysqlEnum('severity', ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).default('HIGH'),
  status: mysqlEnum('status', ['OPEN', 'IN_PROGRESS', 'PENDING', 'RESOLVED', 'CLOSED']).default('OPEN'),
  assignedTo: int('assigned_to'),
  createdBy: varchar('created_by', { length: 100 }).default('AUTOMATED'),
  occurrenceCount: int('occurrence_count').default(1),
  sessionId: varchar('session_id', { length: 100 }),
  lastOccurredAt: timestamp('last_occurred_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow().onUpdateNow(),
})

// Relationships
export const portalUsersRelations = relations(portalUsers, ({ one, many }) => ({
  creator: one(portalUsers, {
    fields: [portalUsers.createdBy],
    references: [portalUsers.id],
    relationName: 'user_created_by',
  }),
  createdUsers: many(portalUsers, {
    relationName: 'user_created_by',
  }),
  assignedTickets: many(issueTickets),
}))

export const issueTicketsRelations = relations(issueTickets, ({ one }) => ({
  assignee: one(portalUsers, {
    fields: [issueTickets.assignedTo],
    references: [portalUsers.id],
  }),
}))
