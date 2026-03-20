# Elio Framework – Implementation Walkthrough

## What was built

This session implemented **Phases 1–5** of the implementation plan.

---

## New Files Created

### Shared / Isomorphic Modules

#### [ElioField.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioField.js)
Chainable field definition builder.

```js
ElioField.string().email().required().unique()  // → VARCHAR(255), Joi email
ElioField.number().default(0)
ElioField.ref(CompanyModel).private()           // → CHAR(36) FK
ElioField.hex(6)                                // → VARCHAR(7)
ElioField.enum(["admin", "user"]).default("user")
ElioField.raw("DATETIME")                       // raw SQL type passthrough
```

Key methods: `.toSQL()`, `.toJoi()`, `.toJSON()`, `.toSchemaEntry()`

Groups: `.public()`, `.private()`, `.group("create")` — a field can belong to multiple groups.

#### [ElioError.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioError.js)
Structured error class with field-level and general errors.

```js
throw ElioError.unauthorized("Invalid Credentials")
throw ElioError.conflict("Email already in use")
throw ElioError.validationError({ email: "Invalid email" })
throw ElioError.notFound("User not found")
```

Serializes to `{ fields: {...}, general: [...] }` per [philosophy.md](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/doc/philosophy.md).

#### [ElioResponse.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioResponse.js)
Standard API response wrapper.

```js
// Success:  { success: true, data: ..., pagination: null, error: null }
ElioResponse.ok(data)
ElioResponse.ok(rows, pagination)

// Error: { success: false, data: null, ..., error: { fields, general } }
ElioResponse.error(elioError)
ElioResponse.sendError(res, elioError)   // also sends HTTP response
```

#### [ElioPagination.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioPagination.js)
Isomorphic pagination — backend creates it, frontend navigates with it.

```js
const pagination = new ElioPagination({ page: 1, elementsPerPage: 20, totalElements: 120 })
pagination.hasNextPage   // true
pagination.toJSON()      // → { page, elementsPerPage, totalElements, hasNextPage, totalPages }

// Frontend (with fetchFn attached):
await pagination.next()  // fetches page 2
await pagination.prev()
await pagination.goTo(5)
```

---

## Modified Files

### [ElioModel.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js) — Rewritten
Now consumes [ElioField](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioField.js#12-303) instances. Backward compat with plain-object/string schemas.

```js
const User = new ElioModel("user", {
  ...ElioModel.User,              // built-in: name, email, phone, role
  age: ElioField.number().public(),
})

User.fields("public")            // → { name, email, role, age }
User.fields("private")           // → { phone }
User.joiSchema()                 // → Joi.object({ name, email, phone, role, age })
User.joiSchema("create")         // → Joi.object for create group only
User.schema                      // → SchemaSyncer-compatible plain object
User.seed([{ name: "admin" }])   // → populate queue (alias: .populate())
ElioModel.User                   // → base auth user field spread
```

### [ElioRoute.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioRoute.js) — Full Pipeline

```js
api.post("/bikes")
  .auth()                         // JWT verification → injects ctx.user
  .permission("admin")            // role check → ElioError.forbidden() if denied
  .input(Bike.joiSchema())        // Joi OR ElioField map → auto-built Joi.object()
  .before(async ({ db, user }) => {
    return { company: await db.company.findOne({ id: user.company_id }) }
  })
  .handle(async ({ db, input, user, company }) => {
    return db.bike.insert({ ...input, owner_id: user.id })
    // ↑ auto-wrapped in ElioResponse.ok()
  })
  .after(async ({ result }) => {
    // optional post-processing
  })
```

All [ElioError](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioError.js#17-106) throws are automatically caught and sent as `ElioResponse.error()`.

### [ElioDB.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioDB.js)
- **Fixed** bug in [find()](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioDB.js#71-137): limit value was being appended to params twice
- **Added** [findPaginated(table, conditions, { page, elementsPerPage })](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioDB.js#157-196) → `{ rows, pagination }`

### [ElioApi.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/ElioApi.js)
- `api.model(elioInstance)` — new DX: pass a pre-built [ElioModel](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioModel.js#22-247) directly
- `api.model("name", schema)` — legacy shorthand still works
- [_wrapHandler](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/ElioApi.js#60-92) uses [ElioResponse](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioResponse.js#24-97) for consistent formatting
- Collection helpers: `db.model.findPaginated()` now exposed

### [index.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/index.js) — Full Exports
```js
import { ElioApi, ElioModel, ElioField, ElioError, ElioResponse, ElioPagination, ElioRoute } from 'elioapi'
```

### Auth Routes
[login.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/routes/auth/login.js) and [signup.js](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/routes/auth/signup.js) now throw [ElioError](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/utils/ElioError.js#17-106) instead of manual `res.status().json()`.

---

## Verification Results

| Test | Result |
|------|--------|
| `node --check` on all 10 new/modified files | ✅ Pass |
| [ElioField](file:///Users/eloifabrega/Documents/CODE/lib/ElioApi/db/ElioField.js#12-303) type factory SQL output | ✅ Pass |
| `ElioModel.fields()` group filtering | ✅ Pass |
| `ElioModel.joiSchema()` Joi validation | ✅ Pass |
| Backward compat with plain-object schemas | ✅ Pass |

---

## Next Phases (Not yet implemented)

Per the plan:
- **Phase 6**: Query builder (`api.bikes.get().with("company").filter({}).pagination(20).exec()`)
- **Phase 7**: Relation fetching (`.with()` backend eager loading)
- **Phase 8**: `ElioModelInstance` — stateful hydrated models (`.update()`, `.delete()`, `.reload()`)
