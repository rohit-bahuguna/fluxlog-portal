# Monitoring Portal — UI Architecture & Design System

This document provides a complete technical breakdown of the frontend UI architecture, design tokens, reusable components, and pages that shape the **Monitoring Portal** UI (`ui/`).

---

## 1. Design System & Styling (`ui/src/styles/global.css`)

The UI is built with a modern **Dark Slate Aesthetic**, customized for developer experience and data density.

### Color Palette & Design Tokens

- **Primary Background:** `#0f172a` (Deep Slate)
- **Card Background:** `#1e293b` (Mid Slate)
- **Border & Hover:** `#334155` (Slate Gray)
- **Text Primary:** `#f8fafc` (Off-White)
- **Text Secondary:** `#94a3b8` (Muted Slate)
- **Primary Accent Gradient:** `linear-gradient(135deg, #38bdf8 0%, #818cf8 100%)` (Sky to Indigo)
- **Danger Gradient:** `linear-gradient(135deg, #ef4444 0%, #f43f5e 100%)` (Rose to Red)

### Role Badges

- **`ADMIN`:** Red pill (`background: rgba(239, 68, 68, 0.2); color: #fca5a5`)
- **`DEVELOPER`:** Blue pill (`background: rgba(56, 189, 248, 0.2); color: #7dd3fc`)
- **`TESTER`:** Green pill (`background: rgba(34, 197, 94, 0.2); color: #86efac`)

---

## 2. Shared Component Library (`ui/src/components/`)

### 2.1 `<Layout />` (`Layout.tsx`)

- **Purpose:** Shell wrapper providing the left sidebar navigation, top header, and page container.
- **Features:**
  - Sidebar with active route indicators and brand logo (`🛡️ Monitoring`).
  - Top header displaying active user email, RBAC role badge, and logout button.
  - Dynamically hides Admin-only navigation links (e.g., _Users & Roles_) based on user permissions.

### 2.2 `<ProtectedRoute />` (`ProtectedRoute.tsx`)

- **Purpose:** Wraps page components to enforce authentication and Role-Based Access Control (RBAC).
- **Features:**
  - Verifies JWT in `sessionStorage`.
  - Redirects unauthenticated users to `/login`.
  - Displays a custom `403 Forbidden` screen if the user's role is not included in `allowedRoles`.

### 2.3 `<StatCard />` (`StatCard.tsx`)

- **Purpose:** High-impact metric card used on dashboard overviews.
- **Props:** `title`, `value`, `subtext`
- **Design:** Displays gradient typography for key numbers (e.g., Total Errors, Peak RAM).

### 2.4 `<TimelineCard />` (`TimelineCard.tsx`)

- **Purpose:** Individual event card inside the **Session Replay** timeline feed.
- **Features:**
  - Color-coded indicator dots (Red for Errors, Yellow for UI Freezes, Blue for Clicks/Navigation).
  - Code syntax blocks for DOM click targets (`button.btn-primary`).
  - Error stack trace display box with scrollable code block.

### 2.5 `<Modal />` (`Modal.tsx`)

- **Purpose:** Accessible modal dialog window with backdrop blur.
- **Features:** Dismiss button, escape support, used for user invites and ERP client registrations.

---

## 3. Page Architecture (`ui/src/pages/`)

```
ui/src/pages/
├── Login.tsx           # Centered dark gradient authentication card
├── Overview.tsx        # System health grid & active client instance table
├── CrashCenter.tsx     # JavaScript error log feed with Session Replay links
├── SessionReplay.tsx   # Chronological event feed for a single browser session
├── ActionLogs.tsx      # Business audit log stream
└── UserManagement.tsx  # Admin portal for user RBAC & ERP tenant key registration
```

### 3.1 `Login.tsx`

- **Route:** `/login`
- **Purpose:** Authenticates portal users with email and password via `POST /api/v1/auth/login`.

### 3.2 `Overview.tsx`

- **Route:** `/`
- **Allowed Roles:** `ADMIN`, `DEVELOPER`, `TESTER`
- **Metrics Displayed:**
  - Total Registered ERP Clients
  - Errors Captured in Last 24 Hours
  - UI Freezes (lags > 100ms) in Last 24 Hours
  - Peak Memory Footprint (MB)

### 3.3 `CrashCenter.tsx`

- **Route:** `/crash-center`
- **Allowed Roles:** `ADMIN`, `DEVELOPER`, `TESTER`
- **Features:** Live feed of JS crashes sorted by timestamp. Provides a direct action link to replay the specific browser session.

### 3.4 `SessionReplay.tsx`

- **Route:** `/session/:sessionId`
- **Allowed Roles:** `ADMIN`, `DEVELOPER`
- **Features:** Vertical timeline of all clicks, route changes, network slowdowns, and errors leading up to a crash.

### 3.5 `ActionLogs.tsx`

- **Route:** `/action-logs`
- **Allowed Roles:** `ADMIN`, `DEVELOPER`, `TESTER`
- **Features:** Stream of business transactions (CREATE, UPDATE, DELETE, APPROVE) sent by deployed ERP backends.

### 3.6 `UserManagement.tsx`

- **Route:** `/user-management`
- **Allowed Roles:** `ADMIN`
- **Features:**
  - Table of portal users with activate/deactivate toggles.
  - Form modal to invite new users and assign roles (`DEVELOPER`, `TESTER`, `ADMIN`).
  - Form modal to register new ERP client tenants and generate secret API keys (`live_...`).

---

## 4. State & Infrastructure Layer

### `ui/src/hooks/useAuth.ts`

Custom hook managing authentication state:

- Reads/writes JWT tokens to `sessionStorage`.
- Validates active session via `GET /api/v1/auth/me`.
- Exports `login()`, `logout()`, `user`, and `loading` states.

### `ui/src/api/client.ts`

Fetch API wrapper (`apiRequest<T>`):

- Automatically attaches `Authorization: Bearer <token>` to requests.
- Handles `401 Unauthorized` responses by clearing local session and redirecting to `/login`.

### `ui/src/app.tsx`

Root SPA router powered by `preact-router` (~1KB footprint).
