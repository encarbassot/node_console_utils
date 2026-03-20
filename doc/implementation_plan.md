# Elio Framework – Implementation Plan

## Overview

Transform the current ElioApi framework from its current state (plain-object schemas, basic CRUD, manual Joi validation) into the vision described in the project context: a model-driven, DX-focused framework with chainable field definitions, automatic validation, serialization/hydration, standardized API responses, and isomorphic modules.

### Current State (what exists)

| Module | Status | Notes |
|--------|--------|-------|
| [ElioApi.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/ElioApi.js) | ✅ Working | Express wrapper, route registration, DB init, auth setup |
| [ElioModel.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js) | ⚠️ Basic | Plain-object schemas (`{ name: "string" }`), `.populate()` |
| [ElioRoute.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioRoute.js) | ⚠️ Basic | `.input()` + `.end()` chain only |
| [ElioDB.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioDB.js) | ✅ Working | MySQL CRUD (find, insert, update, delete) |
| [SchemaSyncer.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/SchemaSyncer.js) | ✅ Working | CREATE IF NOT EXISTS + ALTER for diffs |
| [ElioUser.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/models/ElioUser.js) | ✅ Working | Password hashing, JWT, `.store()`, `.with()` |

### Target State (what we're building)

| Module | Type | Description |
|--------|------|-------------|
| `ElioField` | Shared | Chainable field builder with validation, groups, serialization rules |
| [ElioModel](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js#1-32) | Shared | Rewritten to use ElioField, with `.fields()`, `.seed()`, schema generation |
| `ElioError` | Shared | Structured error class with codes + field-level errors |
| `ElioPagination` | Shared | Isomorphic pagination metadata class |
| [ElioRoute](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioRoute.js#3-78) | Backend | Enhanced pipeline: `.auth()` → `.before()` → `.handle()` → `.after()` |
| `ElioResponse` | Backend | Auto-wraps handler returns into standard `{ success, data, pagination, error }` |

---

## Phase 1: ElioField System

> **Goal**: Replace plain-object field definitions with a chainable, type-safe `ElioField` API.

#### [NEW] [ElioField.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioField.js)

Chainable field builder class. Static factory methods for each type:

```js
// Static factories
ElioField.string()    → new ElioField("string")
ElioField.number()    → new ElioField("number")
ElioField.boolean()   → new ElioField("boolean")
ElioField.date()      → new ElioField("date")
ElioField.text()      → new ElioField("text")
ElioField.ref(Model)  → new ElioField("ref", { model })
ElioField.img()       → new ElioField("img")
ElioField.file()      → new ElioField("file")
ElioField.hex(len)    → new ElioField("hex", { length: len })

// Chainable modifiers (each returns `this`)
.required()
.optional()
.private()       → alias for .group("private")
.public()        → alias for .group("public")
.group(name)     → adds field to named group
.unique()
.default(value)
.email()         → adds email validation rule
.min(n) / .max(n)
```

Internal state per field instance:

```js
{
  _type: "string",
  _required: false,
  _groups: ["public"],  // default group
  _unique: false,
  _default: undefined,
  _rules: [],           // validation rules like { type: "email" }
  _ref: null,           // reference model for ref() type
  _meta: {}             // extra config (length for hex, etc.)
}
```

Key methods:
- `toSQL()` → returns SQL column type string
- `toJoi()` → returns Joi schema for this field
- `toJSON()` → serialization metadata (for frontend)

---

## Phase 2: ElioModel Rewrite

> **Goal**: Rewrite [ElioModel](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js#1-32) to consume `ElioField` instances, provide field groups, and generate Joi/SQL schemas.

#### [MODIFY] [ElioModel.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js)

Changes:
- Constructor accepts `ElioField` instances **and** plain-object shorthand (backward compat)
- Auto-adds [id](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioRoute.js#21-29), `active`, `created_at`, `updated_at` base fields
- `.fields(group)` → returns fields belonging to a named group
- `.joiSchema(group)` → generates Joi validation schema for a group
- `.sqlSchema()` → returns column definitions for `SchemaSyncer`
- `.seed([...])` → rename `.populate()` → `.seed()` (keep `.populate()` as alias)
- Static `ElioModel.User` property providing base user fields

```js
// New DX
const User = new ElioModel("user", {
  email: ElioField.string().email().required().unique(),
  password: ElioField.string().private(),
  name: ElioField.string().required(),
  phone: ElioField.string().optional().private()
})

User.fields("public")     // → { email, name }
User.fields("private")    // → { password, phone }
User.joiSchema("create")  // → Joi.object({ email: ..., name: ..., ... })
```

#### [MODIFY] [SchemaSyncer.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/SchemaSyncer.js)

- Update [syncSchema](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/SchemaSyncer.js#3-74) to accept [ElioModel](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js#1-32) instances directly
- Use `field.toSQL()` instead of manual [mapType()](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/SchemaSyncer.js#137-148) for fields that are `ElioField` instances
- Keep backward compat with plain-object schemas

#### [MODIFY] [ElioApi.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/ElioApi.js)

- Pass [ElioModel](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js#1-32) instances to [syncSchema](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/SchemaSyncer.js#3-74) instead of raw schemas
- Use `model.sqlSchema()` for schema sync

---

## Phase 3: API Response Protocol & ElioError

> **Goal**: Standardize all API responses to `{ success, data, pagination, error }`.

#### [NEW] [ElioResponse.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioResponse.js)

```js
ElioResponse.ok(data, pagination?)  → { success: true, data, pagination: pagination ?? null, error: null }
ElioResponse.error(code, msg, fields?) → { success: false, data: null, pagination: null, error: { code, message, fields } }
```

#### [NEW] [ElioError.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioError.js)

Shared error class:

```js
class ElioError extends Error {
  constructor(code, message, fields = null)
  toJSON() → { code, message, fields }
}
```

Predefined codes: `VALIDATION_ERROR`, `NOT_FOUND`, `UNAUTHORIZED`, `FORBIDDEN`, `INTERNAL_ERROR`

#### [MODIFY] [ElioRoute.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioRoute.js)

- Auto-wrap `handle()` return values with `ElioResponse.ok()`
- Catch `ElioError` instances and format with `ElioResponse.error()`

#### [MODIFY] [requestInput.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/middleware/requestInput.js)

- Return validation errors using `ElioResponse.error("VALIDATION_ERROR", ...)`

---

## Phase 4: Route Pipeline Enhancement

> **Goal**: Add `.auth()`, `.permission()`, `.before()`, `.after()` to [ElioRoute](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioRoute.js#3-78).

#### [MODIFY] [ElioRoute.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioRoute.js)

New pipeline with context injection:

```js
ElioRoute()
  .auth()                          // injects user into ctx
  .permission("admin")             // checks user role
  .input(User.fields("create"))    // accepts ElioField group → auto-generates Joi
  .before(({ user, input }) => {}) // pre-processing, can inject into ctx
  .handle(({ db, user, input }) => result) // main logic
  .after(({ result }) => {})       // post-processing
```

- `.auth()` → pushes JWT middleware, injects `ctx.user`
- `.permission(role)` → checks `ctx.user.role`
- `.before(fn)` → runs before `.handle()`, return value merges into ctx
- `.handle(fn)` → replaces `.end()` (keep `.end()` as alias)
- `.after(fn)` → runs after `.handle()`, receives result
- `.input()` → also accepts `ElioField` group arrays (auto-generates Joi)

---

## Phase 5: ElioPagination

> **Goal**: Isomorphic pagination class shared between backend and frontend.

#### [NEW] [ElioPagination.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioPagination.js)

```js
class ElioPagination {
  constructor({ page, elementsPerPage, totalElements })
  get hasNextPage()
  get totalPages()
  toJSON() → { page, elementsPerPage, totalElements, hasNextPage }
}
```

#### [MODIFY] [ElioDB.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioDB.js)

- Add `findPaginated(table, conditions, { page, elementsPerPage, ...options })`
- Returns `{ rows, pagination: ElioPagination }`

---

## Phase 6: Serialization & Model Hydration

> **Goal**: Enable stateful model instances with `.update()`, `.delete()`, and lazy relation fetching.

#### [NEW] [ElioModelInstance.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/models/ElioModelInstance.js)

Base class for hydrated model instances:

```js
class ElioModelInstance {
  constructor(modelDef, data, apiContext?)
  update(data)   → API call or DB update
  delete()       → API call or DB delete
  reload()       → re-fetch from source
}
```

- Backend instances use `db` context directly
- Frontend instances construct network requests (future phase)

#### [MODIFY] [ElioRoute.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioRoute.js)

- When returning model instances, add `_model` metadata to serialized response

---

## Phase 7: Customizable Model Classes

> **Goal**: Allow developers to extend auto-generated model classes.

Pattern enabled by `ElioModelInstance`:

```js
class Bike extends elioModels["bike"] {
  calculateGear() { return this.gearRatio * 2 }
}
```

#### [MODIFY] [ElioModel.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js)

- Add `.createClass()` method that returns an `ElioModelInstance` subclass wired to this model
- `elioModels["bike"]` returns the auto-generated class

---

## Phase 8: Isomorphic Module Exports

> **Goal**: Separate backend-only vs shared (isomorphic) modules.

#### [MODIFY] [index.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/index.js)

Full exports:

```js
// Backend
export { ElioApi } from './ElioApi.js'
export { ElioRoute } from './utils/ElioRoute.js'
export { ElioDB } from './db/ElioDB.js'

// Shared (isomorphic)
export { ElioModel } from './db/ElioModel.js'
export { ElioField } from './db/ElioField.js'
export { ElioError } from './utils/ElioError.js'
export { ElioPagination } from './utils/ElioPagination.js'
```

#### [MODIFY] [package.json](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/package.json)

- Add `exports` map for subpath imports (`elioapi/shared`, `elioapi/backend`)

---

## User Review Required

> [!IMPORTANT]
> **Phase ordering matters.** Each phase depends on the previous one. I recommend implementing sequentially: Phase 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8.

> [!WARNING]
> **Breaking change for [ElioModel](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js#1-32)**: Phase 2 rewrites the constructor. Backward compatibility is provided by detecting plain-object vs `ElioField` inputs, but the [example.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/example/example.js) file and auth routes will need minor updates.

> [!IMPORTANT]
> **Shall I start with Phase 1 (ElioField)?** This is the foundation everything else depends on. Or would you like to adjust priorities?

---

## Verification Plan

### Automated Tests

Currently no test suite exists. For each phase:

1. **Phase 1 (ElioField)**: Create `/tmp/test-eliofield.js` script that:
   - Creates fields with all static factories
   - Chains modifiers and asserts internal state
   - Tests `.toSQL()`, `.toJoi()`, `.toJSON()` output
   - Run: `node /tmp/test-eliofield.js`

2. **Phase 2 (ElioModel rewrite)**: Create `/tmp/test-eliomodel.js` script that:
   - Creates a model with ElioField definitions
   - Tests `.fields("public")`, `.joiSchema("create")`, `.sqlSchema()`
   - Tests backward compat with plain-object schemas
   - Run: `node /tmp/test-eliomodel.js`

3. **Phase 3–8**: Each phase gets a similar scratch test script

### Manual Verification

After Phase 1–4, update [example/example.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/example/example.js) to use the new APIs and verify:
1. Run `npm run example` — server starts without errors
2. Schema syncs correctly with new ElioField-based models
3. POST `/auth/signup` and `/auth/login` still work
4. Responses follow the new `{ success, data, pagination, error }` format

> [!NOTE]
> Since there is no existing test suite, I'll ask you to confirm each phase works by running the example server before moving to the next phase.
