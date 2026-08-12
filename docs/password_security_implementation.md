# Password & Key Security Implementation

This document describes the security controls and architectural designs implemented in the **FluxLog Portal** to secure user passwords and client API key credentials.

---

## 1. Custom RBAC Permission (`view_passwords`)

### What Was Done
A new granular permission key, `view_passwords`, has been added to the system catalog. The RBAC authorization middleware (both backend `checkPermission` and frontend `hasPermission`) has been modified so that requests for `view_passwords` bypass the default administrator rule. An administrator does not automatically have access to view passwords/keys; they must be explicitly granted the `view_passwords` permission in the user registry.

### Why (Rationale)
By default, the `ADMIN` role is granted access to execute all mutations and operations. However, displaying production client keys and API credentials poses a high security risk. Bypassing the general admin auto-grant behavior enforces the **Principle of Least Privilege** and ensures that even administrators cannot view production keys without explicit authorization (which can be assigned/audited).

---

## 2. API Cache Protection Headers

### What Was Done
All endpoints served under the `/api/v1` prefix have been configured to return HTTP headers that prevent caching:
- `Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate`
- `Pragma: no-cache`
- `Expires: 0`

### Why (Rationale)
When API responses containing unmasked keys or credentials are fetched, there is a risk that browsers, local storage caches, or intermediate proxy servers (such as CDNs or corporate firewalls) might cache the JSON response. If an attacker gains access to the cached resources on a user's machine, they can extract plain-text keys. Disabling caching ensures that these sensitive payloads are never stored in transit or on disk.

---

## 3. Secure Random Default Passwords

### What Was Done
The system's user creation logic has been updated to generate a cryptographically secure, random default password for newly invited users (utilizing `crypto.randomBytes`), rather than using a static, hardcoded password string (`Password123!`).

### Why (Rationale)
Using a single, static default password across all invited users creates a window of vulnerability between when a user is invited and when they first log in and reset their password. An attacker aware of this hardcoded default could pre-emptively hijack the new user account. Randomly generated defaults guarantee that every new invitation starts with a unique, high-entropy secret.

---

## 4. Backend Password Complexity Validation

### What Was Done
A regex validation filter is executed on the backend when users reset or update passwords. The regex enforces a minimum length of 8 characters, at least one uppercase letter, one lowercase letter, one digit, and one special character.

### Why (Rationale)
While frontend validation provides a good user experience, it can easily be bypassed by sending raw HTTP API requests. Requiring validation at the backend database-update layer prevents users or administrators from setting weak, easily guessable passwords (e.g. `qwerty`), neutralizing brute-force dictionary attacks.

---

## 5. UI Shoulder Surfing Prevention

### What Was Done
In the Client Management dashboard details pane, the Connection DSN string and Integration Guide blocks containing client keys are masked by default. The input field is rendered with `type="password"`, and a toggle icon (eye/eye-off) has been introduced to securely reveal or hide the DSN text.

### Why (Rationale)
Even when a user has the appropriate `view_passwords` permission, displaying raw keys in plain text on screen makes them vulnerable to **shoulder surfing**—where unauthorized bystanders or screen recorders capture the key. Hiding the secret behind an interactive toggle ensures that keys are only displayed when the user explicitly intends to view them.

---

## 6. Error & Parameter Sanitization

### What Was Done
The global exception handling middleware intercepts all Elysia runtime validation errors and database errors, mapping them to a standardized, generic error message (e.g., `Validation failed` or `Internal Server Error`) rather than returning the raw error stack trace to the browser.

### Why (Rationale)
If a database validation or schema constraint is violated (for example, if a password is too short or email validation fails), default frameworks may output the invalid parameter values inside the error description. This would write the plain-text password to client-facing response messages and console warning logs. Generic error formatting ensures that raw credentials never leak through system error states.
