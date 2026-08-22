# Web API-key input — safe implementation plan

## Objective
Add an optional Sidekick provider-key input in the Spider web UI without hardcoding, logging, persisting, or exposing the key to Kimi/frontend bundles beyond the request that uses it.

## Design
1. Add a collapsed `API key VietAPI` control inside `SidekickPanel`.
2. Use `<input type="password" autoComplete="off">` with local React state only.
3. Never write the key to `localStorage`, `sessionStorage`, URL, analytics, error messages, or console logs.
4. Add a “Xóa key” action that clears the React state.
5. Send the value only over HTTPS to the same-origin Sidekick route using an `X-Sidekick-Provider-Key` request header.
6. If empty, preserve deployment default behavior using server `VIETAPI_API_KEY`.

## Server boundary
1. Update the Netlify function to read the optional header.
2. Prefer the request key only for that request; otherwise use `process.env.VIETAPI_API_KEY`.
3. Never include the key in responses, logs, cache keys, snapshots, prompts, or cost records.
4. Add a strict maximum length and reject malformed values before provider construction.
5. Add optional auth/rate-limit hooks and no-store/CORS headers.
6. Do not persist the key in Netlify KV or any repository.

## UI behavior
1. Facts remain visible even when no key/provider is configured.
2. AI request shows a clear provider error while deterministic facts/fallback remain available.
3. The key input is visually marked as session-only and not stored.
4. The input is not included in the initial render or server-side HTML.

## Tests
- UI/API request includes the header only when key is non-empty.
- Clearing removes the header on subsequent requests.
- Server uses request key over environment key for one request.
- Server does not return or log the key.
- Empty/malformed/oversized keys are rejected.
- Existing Sidekick tests, full Vitest suite, and production build pass.

## Deployment note
For production, prefer Netlify environment configuration. The web input is an emergency/session override and is not a replacement for a server secret manager. The previously exposed key must be revoked and must not be entered again.
