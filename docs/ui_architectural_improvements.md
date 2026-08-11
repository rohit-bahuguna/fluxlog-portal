# FluxLog Research: UI Architectural Review & Improvements

> This document reviews the Preact frontend architecture, identifying maintainability gaps
> and proposing upgrades for routing, state management, API synchronization, and data visualization.

---

## 1. Routing Migration: Preact-Router to Wouter

### The Issue
Currently, the UI uses `preact-router`.
*   `preact-router` is a legacy routing solution.
*   It does not support nested routes, clean route guards, or programmatic redirection hooks out-of-the-box.
*   Route parameter extraction is error-prone.

### The Solution: Wouter
We will migrate the router to **`wouter`** (a tiny, modern 2KB router optimized for React and Preact).

**Key Advantages:**
*   Provides a clean `useLocation` hook for programmatic navigation.
*   Supports standard path pattern matching (e.g. `/session/:sessionId`).
*   Active community maintenance.

**Code Migration Blueprint:**

```tsx
// App.tsx
import { Router, Route, Switch } from 'wouter';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { ProtectedRoute } from './components/ProtectedRoute';

export function App() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      
      {/* Protected Routes */}
      <Route path="/">
        <ProtectedRoute><Overview /></ProtectedRoute>
      </Route>
      <Route path="/session/:sessionId">
        {(params) => (
          <ProtectedRoute allowedRoles={['ADMIN', 'DEVELOPER']}>
            <SessionReplay sessionId={params.sessionId} />
          </ProtectedRoute>
        )}
      </Route>
      
      {/* Default Catch-all */}
      <Route>
        <Login />
      </Route>
    </Switch>
  );
}
```

---

## 2. API Connection & Session Management

### The Issue
The current API client [client.ts](file:///c:/Users/ADMIN/Desktop/QBH/qbh-monitoring-portal/ui/src/api/client.ts) contains two issues:
1.  **Hardcoded Host**: `const API_BASE = 'http://localhost:4000/api/v1'` is hardcoded. This will fail in production deployments since the API serves on the same domain/port as the UI build.
2.  **Volatile Session Storage**: Auth credentials are saved in `sessionStorage`. Opening the portal in a new tab logs the user out.

### The Solution:
1.  **Dynamic Host Resolution**: Detect the host origin automatically.
2.  **Durable Storage**: Upgrade auth storage to `localStorage`.

```typescript
// ui/src/api/client.ts
const API_BASE = import.meta.env.VITE_API_BASE || '/api/v1';

export async function apiRequest<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('portal_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Resolve absolute URL dynamically based on environment
  const targetUrl = API_BASE.startsWith('http') 
    ? `${API_BASE}${endpoint}` 
    : `${window.location.origin}${API_BASE}${endpoint}`;

  const response = await fetch(targetUrl, {
    ...options,
    headers,
  });

  const json = await response.json();

  if (!response.ok) {
    if (response.status === 401) {
      localStorage.removeItem('portal_token');
      localStorage.removeItem('portal_user');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    throw new Error(json.message || 'API request failed');
  }

  return json.data !== undefined ? json.data : json;
}
```

---

## 3. Global Filter State Syncing

### The Issue
As developers click through different tabs (e.g. from "Overview" to "Diagnostic Logs" to "Issues"), their selected client/tenant filter gets lost because state is maintained locally in each page.

### The Solution: Global State Provider
We will create a lightweight state provider using Preact Context to persist the globally selected project/tenant and filters:

```typescript
// ui/src/context/FilterContext.tsx
import { createContext } from 'preact';
import { useState, useContext } from 'preact/hooks';

interface FilterContextType {
  activeTenant: string;
  setActiveTenant: (tenant: string) => void;
  timeRange: string;
  setTimeRange: (range: string) => void;
}

const FilterContext = createContext<FilterContextType | undefined>(undefined);

export function FilterProvider({ children }: { children: any }) {
  const [activeTenant, setActiveTenant] = useState<string>('ALL');
  const [timeRange, setTimeRange] = useState<string>('24h');

  return (
    <FilterContext.Provider value={{ activeTenant, setActiveTenant, timeRange, setTimeRange }}>
      {children}
    </FilterContext.Provider>
  );
}

export function useGlobalFilters() {
  const context = useContext(FilterContext);
  if (!context) throw new Error('useGlobalFilters must be used within a FilterProvider');
  return context;
}
```
Wrap this provider in `main.tsx` so selected filters carry over across dashboard views.

---

## 4. Upgrading Chart Visualizations

### The Issue
Currently, charts are custom SVG vectors rendered from simulated datasets. They lack interactive tooltips, multiple series overlay, and proper axis labels.

### The Solution
We will install **`apexcharts`** or use **`chart.js`** inside a canvas wrapper to render high-fidelity, interactive, and responsive telemetry charts. This supports hovering, dynamic data reloading, and legend toggling.

```bash
# In ui/ directory:
npm install apexcharts
```

```tsx
// Example interactive telemetry chart component
import { useEffect, useRef } from 'preact/hooks';
import ApexCharts from 'apexcharts';

export function TelemetryChart({ title, data, color, unit }) {
  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chartRef.current) return;

    const options = {
      chart: { type: 'line', height: 120, sparkline: { enabled: true } },
      stroke: { curve: 'smooth', width: 2, colors: [color] },
      series: [{ data: data.map(d => d.value) }],
      labels: data.map(d => d.label),
      tooltip: { y: { formatter: (val: number) => `${val}${unit}` } }
    };

    const chart = new ApexCharts(chartRef.current, options);
    chart.render();

    return () => chart.destroy();
  }, [data]);

  return (
    <div class="bg-[#1d2027] border border-[#1e293b] rounded p-4">
      <div class="text-xs font-mono text-slate-300 mb-2">{title}</div>
      <div ref={chartRef}></div>
    </div>
  );
}
```
This modernizes our analytics visualizations, matching the aesthetics of Datadog or Sentry.
