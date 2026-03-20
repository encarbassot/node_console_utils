## Plan: ElioApiAdapter Frontend & Contract

This plan defines the architecture, developer experience, and backend-frontend contract for the ElioApiAdapter frontend system. The goal is to make backend data feel like a local, chainable, stateful ORM, while transparently handling authentication, model hydration, state, and network. The contract ensures predictable, minimal-boilerplate integration, with JWT-based authentication and robust error/pagination handling.

**Steps**
1. **Frontend Adapter Core**
   - Implement `ElioApiAdapter` class with initialization accepting `baseUrl`, `models`, and optional `transport`.
   - Expose `api.model('name')` for query builder access.
   - Support model registration and dynamic model class extension.

2. **Model System**
   - Models extend `ElioModel`, are stateful, and support instance methods (e.g., `save`, `delete`).
   - Model instantiation from API responses, with field mapping and method binding.
   - Ensure single-instance identity via internal store.

3. **Query Builder**
   - Chainable builder supporting:
     - `.where(field, value|operator, value)`
     - `.whereIn`, `.whereNull`
     - `.orderBy(field, direction)`
     - `.limit`, `.offset`, `.page`, `.paginate`
     - `.select(fields)`, `.with(relation)`
   - Terminal methods: `.get()`, `.first()`, `.find(id)`, `.paginate()`
   - Mutations: `.create(data)`, `.update(id, data)`, `.delete(id)`

4. **State Store**
   - Internal store per model type, keyed by ID.
   - On fetch, update or reuse existing instances.
   - Expose cache/optimistic update hooks for UI sync.

5. **Authentication Handling**
   - All requests auto-attach Bearer JWT from storage (e.g., localStorage).
   - Login method: `api.login({ email, password })` returns and stores access/refresh tokens.
   - Token refresh logic: auto-refresh on expiry, retry original request.
   - Logout method clears tokens and state.

6. **Network Transport**
   - Default: `fetch` with JSON, error, and auth handling.
   - Allow override with custom transport (e.g., axios).
   - All requests conform to backend contract (see below).

7. **Response Normalization**
   - Convert API JSON to model instances.
   - Handle pagination metadata, errors, and model hydration.
   - Standardize error handling: throw `ElioError` on failure.

8. **Error & Pagination Handling**
   - All errors are instances of `ElioError` with field/general structure.
   - Pagination responses include `ElioPagination` metadata and helpers.

9. **React/Framework Integration**
   - Provide optional hooks (e.g., `useQuery`) for data, loading, error state.
   - Adapter remains framework-agnostic.

10. **Extensibility & Future-Proofing**
    - Design for live queries, websocket sync, offline mode, and relationship loaders.

---

### Backend-Frontend Contract

**Authentication**
- All requests (except login/refresh) require `Authorization: Bearer <JWT>` header.
- Login endpoint returns `{ accessToken, refreshToken, user }`.
- Refresh endpoint returns new tokens.
- Adapter manages token storage, refresh, and header injection.

**API Response Format**
- Success:
  ```json
  {
    "success": true,
    "data": { ... } | [ ... ],
    "pagination": { ... } | null,
    "error": null,
    "_model": "modelName" // optional, for hydration
  }