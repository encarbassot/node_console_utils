# ElioApi – Technical Reference

> Model-driven Express.js framework with isomorphic schema definitions, auto DB sync, JWT auth, email service, and a frontend adapter. Every module is optional — the framework runs with zero, one, or all modules enabled.

## Exports

```js
// Backend (Node.js)
import { ElioApi, ElioRoute, elioPaginatedResponse, ElioDB } from 'elioapi'

// Shared (isomorphic — works in both frontend & backend)
import { ElioModel, ElioField, ElioEntity, ElioError, ElioResponse, ElioPagination } from 'elioapi'

// Frontend-only
import { ElioApiAdapter, ElioField, ElioPagination, ElioError, ElioModel } from 'elioapi/frontend'
```

---

## 1. ElioApi — Core Framework

### Initialization

```js
import { ElioApi, ElioModel, ElioField } from 'elioapi'

const api = new ElioApi({
  port: 3000,                       // default 3000. If taken and not user-defined, auto-increments
  host: '127.0.0.1',
  name: "My API",
  version: "1.0.0",
  isProduction: false,
  frontendUrl: "http://localhost:5173",

  // Database — optional. If null, no DB features.
  db: {
    host: 'localhost',
    user: 'root',
    password: 'pass',
    database: 'mydb',
    port: 3306,
    sync: true,                     // auto-sync schema (CREATE/ALTER TABLE)
  },

  // Auth — optional. Requires db + a registered 'user' model.
  autoHandleAuth: true,             // mounts /auth/* routes automatically
  auth: {
    emailValidation: false,         // require email verification on signup
    codeLength: 6,                  // verification code length
    codeExpiry: 20 * 60 * 1000,     // verification code TTL (ms)
  },

  // Mailer — optional. Activated only when config.mailer is provided.
  mailer: {
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    user: 'you@gmail.com',
    pass: 'app-password',
    from: '"My App" <you@gmail.com>',
    templatesDir: './emails',       // EJS templates directory
    renderer: null,                 // custom: (templatePath, data) => html
    maxPerMinute: 60,               // rate limit (0 = unlimited)
    retries: 3,                     // retry attempts per email
  },
})
```

### Instance Properties

| Property      | Type                     | Description                                        |
|---------------|--------------------------|----------------------------------------------------|
| `api.app`     | `express.Application`    | The raw Express app. Use for custom middleware.     |
| `api.db`      | `ElioDB \| null`          | Database instance (set during `start()`).           |
| `api.models`  | `{ [name]: ElioModel }`  | Registered model registry.                         |
| `api.config`  | `object`                 | Merged configuration.                              |
| `api.server`  | `http.Server \| null`     | HTTP server (set after `start()`).                  |
| `api.mailer`  | `ElioMailer \| undefined` | Mailer module (only if `config.mailer` provided).   |
| `api.codeWaiting` | `CodeVerificationList` | Shared verification code manager.                  |

### Express Access

```js
// Direct Express access — ElioApi never hides Express
api.app.use(cors({ origin: '*' }))
api.app.use('/static', express.static('public'))
api.app.set('trust proxy', true)

// Custom middleware
api.app.use((req, res, next) => {
  req.startTime = Date.now()
  next()
})
```

### Route Registration

Two modes: handler-less (returns `ElioRoute` builder) or handler (registers directly).

```js
// Fluent pipeline (recommended)
api.get('/tasks')
  .auth()
  .handle(async ({ db, user }) => db.task.find({ user_id: user.id }))

// Direct handler (Express-compatible, receives ctx instead of req/res/next when arity <= 1)
api.get('/health', () => ({ status: 'ok' }))

// With Express-style handler (arity > 1 bypasses ctx wrapping)
api.get('/raw', (req, res) => res.send('hello'))

// All methods: api.get(), api.post(), api.put(), api.delete(), api.patch()
```

### Router (for modular route files)

```js
// routes/tasks.js
export default (api) => {
  const router = api.router() // Express Router with ElioRoute DX

  router.get('/')
    .auth()
    .handle(async ({ db, user }) => db.task.find({ user_id: user.id }))

  router.post('/')
    .auth()
    .input(TaskModel.fields('create'))
    .handle(async ({ db, user, input }) => db.task.insert({ ...input, user_id: user.id }))

  return router
}

// index.js
api.app.use('/tasks', tasksRouter(api))
```

### Model Registration

```js
// Preferred: pass ElioModel instance
const Task = new ElioModel('task', {
  title: ElioField.string().required().public(),
  completed: ElioField.boolean().default(false).public(),
  user_id: ElioField.ref('user').public(),
})
api.model(Task)

// Legacy shorthand
api.model('task', { title: 'string', completed: 'boolean' })
```

After `start()`, registered models create collection helpers on `db`:

```js
// These are auto-generated from model names:
db.task.find(conditions, options)
db.task.findOne(conditions)
db.task.findPaginated(conditions, { page, elementsPerPage })
db.task.insert(data)           // auto-generates UUID for 'id' and other uuid fields
db.task.update(data, conditions)
db.task.delete(conditions)
```

### Startup & Shutdown

```js
await api.start()     // connects DB, syncs schema, seeds data, mounts auth, starts HTTP
await api.close()     // destroys modules, closes DB, stops HTTP
```

### Handler Context (`ctx`)

Every route handler receives a `ctx` object:

```js
api.post('/example')
  .auth()
  .input(schema)
  .before(async ({ db }) => ({ company: await db.company.findOne({...}) }))
  .handle(async (ctx) => {
    ctx.req          // Express Request
    ctx.res          // Express Response
    ctx.next         // Express next()
    ctx.db           // ElioDB instance
    ctx.user         // Authenticated user (from JWT) or null
    ctx.membership   // Workspace membership (from .permission({workspace:true}))
    ctx.input        // Validated request body
    ctx.config       // API config
    ctx.codeWaiting  // CodeVerificationList
    ctx.api          // ElioApi instance
    ctx.mailer       // ElioMailer (if configured)
    // + any properties injected by .before() hooks
  })
```

### Handler Return Conventions

| Return Value    | Behavior                                                    |
|-----------------|-------------------------------------------------------------|
| `data`          | Wrapped in `ElioResponse.ok(data)` → `{ success: true, data }` |
| `false`         | Sends `ElioError.badRequest('Operation failed')`            |
| `undefined`     | No response sent (assumes handler called `res.json()` manually) |
| `{ success, ... }` | Sent as-is (already ElioResponse-shaped)                |
| `throw ElioError` | Caught and sent as structured error response              |
| `throw Error`   | Caught, wrapped as `ElioError.internal()`                   |

---

## 2. ElioRoute — Fluent Pipeline

```js
api.post('/bikes')
  .auth()                                    // 1. JWT verification → ctx.user
  .permission('admin')                       // 2. Role check (global)
  .permission('manager', { workspace: true })// 2. Role check (workspace-scoped)
  .input(BikeModel.fields('create'))         // 3. Validate body (ElioField map or Joi)
  .before(async ({ db, user }) => {          // 4. Pre-hook (return merges into ctx)
    const co = await db.company.findOne({ id: user.company_id })
    if (!co) throw ElioError.notFound('Company not found')
    return { company: co }
  })
  .handle(async ({ db, input, company }) => {// 5. Main handler
    return db.bike.insert({ ...input, company_id: company.id })
  })
  .after(async ({ result }) => {             // 6. Post-hook (can modify result)
    return result
  })
```

### Permission Modes

**Global:** checks `user.role` directly.
```js
.permission('admin')                  // user.role must be 'admin'
.permission(['admin', 'manager'])     // user.role must be one of these
```

**Workspace-scoped:** checks role from `workspace_member` table. Requires `workspace_id` in params/body/query. Attaches `ctx.membership`.
```js
.permission('manager', { workspace: true })
// Role hierarchy: owner(5) > admin(4) > manager(3) > worker(2) > viewer(1)
// "manager" means the user needs weight >= 3
```

### Input Validation

Accepts ElioField maps or Joi schemas:
```js
.input(TaskModel.fields('create'))     // ElioField map
.input(Joi.object({ name: Joi.string().required() }))  // Joi schema
```

---

## 3. ElioField — Field Definition & Validation

### Type Factories

```js
ElioField.string()       // VARCHAR(255)
ElioField.number()       // INT
ElioField.boolean()      // BOOLEAN
ElioField.date()         // DATETIME
ElioField.text()         // TEXT
ElioField.uuid()         // CHAR(36), auto-generated on insert
ElioField.ref(model)     // CHAR(36) with FK to model.id
ElioField.enum([...])    // ENUM type
ElioField.hex(6)         // VARCHAR(7)
ElioField.img()          // VARCHAR(512)
ElioField.file()         // VARCHAR(512)
ElioField.raw('BIGINT')  // Raw SQL type passthrough
```

### Chainable Modifiers

```js
ElioField.string()
  .required()            // must be present
  .optional()            // can be absent
  .unique()              // UNIQUE constraint
  .primary()             // PRIMARY KEY
  .default('hello')      // default value
  .public()              // group: "public" (exposed in serialization)
  .private()             // group: "private" (hidden from serialization)
  .group('create')       // custom group name
  .immutable()           // cannot change after creation (ElioEntity enforces)
  .readonly()            // server-managed, client cannot set (ElioEntity enforces)
  .editable()            // explicit opt-in (default behavior)

  // Validation rules
  .email()               // RFC email pattern
  .min(3)                // min length (string) or min value (number)
  .max(50)               // max length (string) or max value (number)
  .pattern(/regex/)      // regex pattern match
```

### Base Fields (auto-added to every ElioModel)

```js
id:         ElioField.uuid().primary()              // CHAR(36) auto-generated
active:     ElioField.boolean().default(true)
created_at: ElioField.raw("DATETIME").default("CURRENT_TIMESTAMP")
updated_at: ElioField.raw("DATETIME").default("CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP")
```

### Validation

```js
// Single field
const { value, error } = field.validate(rawValue, 'fieldName')

// Full body against field map
const { value, errors } = ElioField.validateBody(fieldMap, body)
// errors: null if valid, or { fieldName: errorMessage }
```

### ElioField.from() — Universal Normalizer

Accepts any schema format and returns an ElioField instance:

```js
ElioField.from('string')              // → ElioField.string()
ElioField.from('number:0:100')        // → ElioField.number().min(0).max(100)
ElioField.from(String)                // → ElioField.string()
ElioField.from(Number)                // → ElioField.number()
ElioField.from(Boolean)               // → ElioField.boolean()
ElioField.from(Date)                  // → ElioField.date()
ElioField.from(/^[a-z]+$/)            // → ElioField.string().pattern(/^[a-z]+$/)
ElioField.from(['a', 'b'])            // → ElioField.enum(['a', 'b'])
ElioField.from(joiSchema)             // → mapped via .describe()
ElioField.from(zodSchema)             // → mapped via ._def
ElioField.from({ type: 'string', required: true, min: 3 }) // → config object
```

### Joi/Zod Interop

```js
// Convert ElioField → Joi (pass the Joi library, no hard dep)
const joiSchema = myField.toJoi(Joi)

// Convert ElioField → Zod
const zodSchema = myField.toZod(z)
```

### SQL Generation

```js
field.toSQL()          // → 'VARCHAR(255)', 'INT', 'ENUM(...)', etc.
field.toSchemaEntry()  // → { type: 'VARCHAR(255)', primary: true, unique: true, ... }
field.toJSON()         // → { type, required, groups, rules, ... }
```

---

## 4. ElioModel — Schema Definition

```js
const User = new ElioModel('user', {
  ...ElioModel.User,                    // name, email, phone, role presets
  age: ElioField.number().public(),
  verified: ElioField.boolean().default(false).private(),
})

// Mixed formats work (all normalized via ElioField.from):
const Flexible = new ElioModel('item', {
  name: 'string',
  count: Number,
  email: /^[\w]+@[\w]+\.[a-z]+$/,
  status: ['draft', 'published'],
  score: 'number:0:100',
  bio: ElioField.text().optional().public(),
})
```

### API

```js
model.name                       // 'user'
model.fields()                   // all fields: { name: ElioField, ... }
model.fields('public')           // only fields tagged .public()
model.fields('create')           // only fields tagged .group('create')
model.validate('create', body)   // → { value, errors }
model.schema                     // plain object for SchemaSyncer
model.toJSON()                   // serializable metadata for frontend
model.seed(data)                 // queue data for auto-insert on start()
model.seed([{...}, {...}])       // bulk seed
```

### Static Presets

```js
ElioModel.User = {
  name:  ElioField.string().required().public(),
  email: ElioField.string().email().required().unique().public(),
  phone: ElioField.string().optional().private(),
  role:  ElioField.enum(["admin", "user"]).default("user").public(),
}
```

---

## 5. ElioEntity — Isomorphic Entity Class Factory

Creates a base class from an ElioModel that can be extended and used in both frontend and backend.

```js
import { ElioEntity, ElioModel, ElioField } from 'elioapi'

const TaskModel = new ElioModel('task', {
  title: ElioField.string().required().public(),
  completed: ElioField.boolean().default(false).public(),
  priority: ElioField.number().default(0).public(),
  user_id: ElioField.ref('user').immutable().public(),
})

class Task extends ElioEntity(TaskModel) {
  get isComplete() { return this.completed }
  toggle() { this.set('completed', !this.completed) }
}

const t = new Task({ title: 'Buy milk', user_id: '...', completed: false })
t.title           // 'Buy milk'
t.isComplete       // false
t.toggle()         // sets completed = true
t.set('user_id', 'x') // throws: immutable field

t.validate()       // → { valid: true, errors: null }
t.toJSON()         // → { title, completed, priority } (public fields only)
t.toJSON('all')    // → all model fields
t.with('title', 'completed') // → { title, completed }

// Static access
Task.modelName     // 'task'
Task.model         // the ElioModel instance
Task.fields('public')
Task.schema
```

### Shared Model Pattern (monorepo)

```
project-root/
├── models/          ← shared, zero dependencies on elioapi
├── api/
└── frontend/
```

```js
// models/Task.js — factory function (no import of elioapi)
export const Task = (ElioModel, ElioField, ElioEntity) => {
  const model = new ElioModel('task', {
    title: ElioField.string().required().public(),
    completed: ElioField.boolean().default(false).public(),
  })

  class Task extends ElioEntity(model) {
    get isComplete() { return this.completed }
  }

  return { model, Task }
}

// models/index.js
export function createModels(ElioModel, ElioField, ElioEntity) {
  return {
    Task: Task(ElioModel, ElioField, ElioEntity),
  }
}

// api/index.js
import { ElioApi, ElioModel, ElioField, ElioEntity } from 'elioapi'
import { createModels } from '../models/index.js'
const { Task } = createModels(ElioModel, ElioField, ElioEntity)
api.model(Task.model)
```

---

## 6. ElioDB — MySQL ORM

### Direct Access (bypassing models)

```js
// Raw SQL
const rows = await db.query('SELECT * FROM users WHERE id = ?', [userId])

// CRUD
await db.find('users', { active: true }, { limit: 10, orderBy: 'name', order: 'ASC' })
await db.find('users', { id: [1, 2, 3] })  // IN query
await db.findOne('users', { email })
const { rows, pagination } = await db.findPaginated('users', {}, { page: 1, elementsPerPage: 20 })
await db.insert('users', { name, email })
await db.insert('users', [{ name: 'A' }, { name: 'B' }])  // bulk insert
await db.update('users', { name: 'New' }, { id: userId })  // WHERE required (safety)
await db.delete('users', { id: userId })                    // WHERE required (safety)
```

### Collection Helpers (auto-generated from models)

```js
// After api.model(Task), these are available:
db.task.find(conditions, options)
db.task.findOne(conditions)
db.task.findPaginated(conditions, { page, elementsPerPage, orderBy, order })
db.task.insert(data)         // auto-injects UUIDs for uuid()-typed fields
db.task.update(data, conditions, options)
db.task.delete(conditions)
```

### Using a Custom DB

You can bypass ElioDB entirely and use your own database:

```js
const api = new ElioApi({ port: 3000 }) // no db config

// Use your own DB in handlers:
api.get('/users', async ({ req }) => {
  const users = await myCustomDb.query('SELECT * FROM users')
  return users
})

// Or inject it manually:
api.app.use((req, res, next) => {
  req.myDb = myPrisma
  next()
})

api.get('/users')
  .handle(async ({ req }) => {
    return req.myDb.user.findMany()
  })
```

### Schema Auto-Sync

When `db.sync: true`, on `start()` the framework:
1. `CREATE TABLE IF NOT EXISTS` for new models
2. `ALTER TABLE ADD COLUMN` for new fields
3. `ALTER TABLE DROP COLUMN` for removed fields
4. Handles foreign keys, ENUMs, defaults, `CURRENT_TIMESTAMP`

---

## 7. ElioMailer — Email Module

Activated only when `config.mailer` is provided. Available as `ctx.mailer` in handlers and `api.mailer` on the instance.

```js
// Send immediately
await mailer.sendEmail(to, subject, text, html?, options?)
await mailer.sendTemplatedEmail(to, 'welcome.ejs', 'Welcome!', { name: 'Alice' }, options?)

// Queue for batch sending
mailer.queue({ to, subject, text })
mailer.queue({ to, subject, template: 'invite.ejs', data: { name } })
const { sent, failed, errors } = await mailer.flush()
```

### Custom Renderer

```js
new ElioApi({
  mailer: {
    host: '...', port: 587, user: '...', pass: '...',
    renderer: async (templatePath, data) => {
      // Use Handlebars, MJML, React Email, or anything
      const source = fs.readFileSync(templatePath, 'utf8')
      return handlebars.compile(source)(data)
    }
  }
})
```

### Auth Integration

If both `mailer` and `auth.emailValidation` are configured, signup auto-sends verification emails. If mailer is not configured, verification codes are logged to console as fallback.

**Bundled templates** (in `modules/templates/`):
- `verification.ejs` — email verification code
- `password-reset.ejs` — password reset code

---

## 8. Auth System

Auto-mounted at `/auth/*` when `autoHandleAuth: true` and a `'user'` model is registered.

### Architecture

- **Two-table strategy:** `user` (profile) + `user_passwords` (hash + salt, auto-created)
- **JWT tokens:** access (1h, localStorage) + refresh (1d, httpOnly cookie)
- **Password hashing:** scrypt with random 16-byte salt
- **Timing-safe** code verification

### Routes

| Method | Path                     | Auth | Description                                |
|--------|--------------------------|------|--------------------------------------------|
| POST   | `/auth/signup`           | No   | Register. Body: `{ name, email, password, phone? }` |
| POST   | `/auth/login`            | No   | Login. Body: `{ email, password }`. Returns `{ accessToken, user }` |
| POST   | `/auth/refresh`          | No   | Exchange httpOnly cookie for new access+refresh tokens |
| POST   | `/auth/logout`           | No   | Clears httpOnly cookie                     |
| POST   | `/auth/password/change`  | Yes  | Body: `{ oldPassword, password }`          |
| POST   | `/auth/password/request-reset` | No | Body: `{ email }`. Sends code via mailer |
| POST   | `/auth/password/reset`   | No   | Body: `{ email, code, password }`          |

### ElioUser (used internally)

```js
import { ElioUser } from 'elioapi/models/ElioUser.js'

const user = new ElioUser({ id, name, email, phone }, { password: hash, salt })
user.verifyPassword(plaintext)   // → boolean
user.signJWT(config)             // → JWT string (sets user.jwt)
await user.store(db)             // → inserts into user + user_passwords tables
user.with('name', 'email')      // → { name, email } (safe extraction)
```

---

## 9. ElioApiAdapter — Frontend Client

```js
import { ElioApiAdapter } from 'elioapi/frontend'

const api = ElioApiAdapter.create({
  apiUrl: 'http://localhost:3000',
  onUnauthorized: () => window.location.href = '/login',
})
```

### Auth

```js
await api.auth.login({ email, password })     // stores tokens automatically
await api.auth.tryAutoLogin()                  // restore session from cookie
await api.auth.logout()
await api.auth.me()                            // get current user
await api.auth.refresh()                       // manual token refresh
api.auth.isAuthenticated()                     // → boolean
api.auth.getToken()                            // → raw JWT string
api.auth.onUserChange(user => { ... })         // subscribe to auth changes
```

### Model Queries (Proxy-based)

```js
const { data: tasks } = await api.tasks.get()
const { data: task }  = await api.tasks.find(id)
const { data: task }  = await api.tasks.create({ title: 'Buy milk' })
await api.tasks.update(id, { completed: true })
await api.tasks.delete(id)
```

### Query Builder

```js
const { data, pagination } = await api.tasks
  .where('active', true)
  .where('priority', '>=', 3)
  .whereIn('status', ['open', 'in_progress'])
  .orderBy('created_at', 'desc')
  .limit(20)
  .page(2)
  .paginate()
```

### .as(Class) — Hydration

```js
import { Task } from '../models/Task.js'

const { data: tasks } = await api.tasks.get().as(Task)
tasks[0].isComplete  // getter works
tasks[0].toggle()    // class method works

const { data: task } = await api.tasks.find(id).as(Task)
```

### Raw Requests

```js
const { success, data } = await api.get('/custom-endpoint', { page: 2 })
const { success, data } = await api.post('/webhook', { payload })
```

### Custom Routes

```js
const result = await api.tasks
  .route('export')
  .input({ format: 'csv' })
  .execRoute()
```

### Auto Token Refresh

On 401 responses, the adapter automatically:
1. Calls `/auth/refresh` (httpOnly cookie sent by browser)
2. Gets a new access token
3. Retries the original request
4. If refresh also fails → calls `onUnauthorized()`

Multiple concurrent 401s are deduplicated — only one refresh request fires.

---

## 10. ElioError — Structured Errors

```js
throw ElioError.notFound('Task not found')
throw ElioError.unauthorized('Invalid token')
throw ElioError.forbidden('Admin only')
throw ElioError.badRequest('Missing field')
throw ElioError.conflict('Email already in use', generalMsg?)
throw ElioError.internal('Something broke')
throw ElioError.validationError({ email: 'Invalid email', name: 'Too short' }, 'Validation failed')

// Custom
throw new ElioError('CUSTOM_CODE', 'Message', {
  fields: { email: 'Taken' },
  general: ['Custom error message']
})
```

### HTTP Status Mapping (automatic)

| Code               | HTTP Status |
|--------------------|-------------|
| VALIDATION_ERROR   | 400         |
| BAD_REQUEST        | 400         |
| UNAUTHORIZED       | 401         |
| FORBIDDEN          | 403         |
| NOT_FOUND          | 404         |
| CONFLICT           | 409         |
| INTERNAL_ERROR     | 500         |

---

## 11. ElioResponse — Standardized Format

Every response follows this shape:

```js
// Success
{ success: true, data: {...}, pagination: null, error: null }

// Error
{ success: false, data: null, pagination: null, error: { fields: {...}, general: [...] } }

// With pagination
{ success: true, data: [...], pagination: { page, elementsPerPage, totalElements, hasNextPage, totalPages }, error: null }
```

### Helpers

```js
ElioResponse.ok(data)                    // success response
ElioResponse.ok(rows, pagination)        // paginated response
ElioResponse.error(elioError)            // error response
ElioResponse.sendError(res, elioError)   // send error to res with correct HTTP status
```

### Paginated Response in Handlers

```js
import { elioPaginatedResponse } from 'elioapi'

api.get('/tasks')
  .handle(async ({ db, req }) => {
    const { rows, pagination } = await db.task.findPaginated({}, { page: req.query.page || 1 })
    return elioPaginatedResponse(rows, pagination)
  })
```

---

## 12. ElioPagination

```js
const pag = new ElioPagination({ page: 1, elementsPerPage: 20, totalElements: 100 })
pag.page               // 1
pag.totalPages          // 5
pag.hasNextPage         // true
pag.hasPrevPage         // false
pag.offset              // 0

// Frontend navigation (requires fetchFn)
await pag.next()
await pag.prev()
await pag.goTo(3)

pag.toJSON()            // serializable metadata
ElioPagination.fromJSON(json, fetchFn)
```

---

## 13. CodeVerificationList

Generates and verifies single-use codes (email verification, password reset, etc.).

```js
const cvl = new CodeVerificationList({
  length: 6,                            // code length
  charset: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  expiry: 20 * 60 * 1000,               // 20 min TTL
  maxTries: 5,                           // max verification attempts
})

const { code } = cvl.push(userData)      // generate and store code
const entry = cvl.check(code, userData)  // verify (single-use, deletes on match)
cvl.remove(userData)                      // manual removal
cvl.sanitize()                            // sweep expired codes
```

Timing-safe comparison via `crypto.timingSafeEqual` prevents timing attacks.

---

## 14. Utility Functions

### JWT

```js
import { jwtSign, unzipJWT } from 'elioapi/utils/jwt.js'
const token = jwtSign({ id: user.id, for: 'ACCESS' }, { JWT_TIMEOUT: 3600, JWT_SECRET: '...' })
const payload = unzipJWT(token, { JWT_SECRET: '...' })
```

### Crypto

```js
import { hashPassword, obfuscateEmail } from 'elioapi/utils/crypto.js'
const { hash, salt } = hashPassword('password123')
const masked = obfuscateEmail('user@example.com') // → 'u***@e******.com'
```

### Console

```js
import * as elioConsole from 'elioapi/utils/console.js'
// Also: ElioApi.console

elioConsole.c('green', 'Success!')
elioConsole.c('red', 'Error!')
// Colors: reset, black, red, green, yellow, blue, magenta, cyan, white

elioConsole.createAsciiBox(['Line 1', 'Line 2'], {
  title: 'My Box', titleColor: 'yellow',
  footer: 'v1.0', borderColor: 'cyan',
})

elioConsole.createAsciiTable(matrix, {
  outerBox: true, separatorHeader: true,
  headerColor: 'cyan', cellColor: 'white',
})
```

---

## 15. Module Design Philosophy

1. **Every module is optional.** The framework runs with `new ElioApi({ port: 3000 })` — no DB, no mailer, no auth.
2. **No hard dependencies between modules.** Mailer doesn't require DB. Auth works without mailer (codes logged to console).
3. **Graceful degradation.** If a module isn't configured, `ctx.moduleName` is `undefined`. Check before using.
4. **Zero-cost when unused.** Modules not configured are never imported (dynamic `import()`).
5. **Config-driven activation.** Provide the config key → module initializes. Omit it → nothing happens.

### Module Lifecycle

```
new ElioApi(config)     → constructor: sets up Express, middleware, config
api.model(...)          → registers models (before start)
await api.start()       → connects DB, syncs schema, seeds data, inits modules, mounts auth, listens
await api.close()       → destroys modules, closes DB, stops server
```

### Custom Module Pattern

```js
class MyStorage {
  constructor(config) { this.bucket = config.bucket }
  async init(api) { /* called during api.start() */ }
  async destroy() { /* called during api.close() */ }
  async upload(file) { /* ... */ }
}

// Register before start:
api._registerModule('storage', new MyStorage({ bucket: 's3://...' }))

// Use in handlers:
api.get('/upload').handle(async ({ storage }) => storage.upload(...))
```

---

## 16. Full Example

```js
import { ElioApi, ElioModel, ElioField, ElioEntity, ElioError, elioPaginatedResponse } from 'elioapi'

const api = new ElioApi({
  name: '🚀 My API',
  port: 3050,
  db: { host: 'localhost', user: 'root', password: '', database: 'myapp', sync: true },
  mailer: { host: 'smtp.gmail.com', port: 587, user: '...', pass: '...' },
  auth: { emailValidation: true },
})

// Define models
const User = new ElioModel('user', {
  ...ElioModel.User,
  role: ElioField.enum(['user', 'admin']).default('user').public(),
})

const Task = new ElioModel('task', {
  title: ElioField.string().required().min(1).max(200).public(),
  completed: ElioField.boolean().default(false).public(),
  user_id: ElioField.ref('user').immutable().public(),
})

// Seed default admin
User.seed({ name: 'Admin', email: 'admin@test.com', role: 'admin' })

api.model(User)
api.model(Task)

// Routes
api.get('/tasks')
  .auth()
  .handle(async ({ db, user, req }) => {
    const { rows, pagination } = await db.task.findPaginated(
      { user_id: user.id }, { page: req.query.page || 1 }
    )
    return elioPaginatedResponse(rows, pagination)
  })

api.post('/tasks')
  .auth()
  .input(Task.fields('public'))
  .handle(async ({ db, user, input }) => {
    return db.task.insert({ ...input, user_id: user.id })
  })

api.put('/tasks/:id')
  .auth()
  .before(async ({ db, req, user }) => {
    const task = await db.task.findOne({ id: req.params.id, user_id: user.id })
    if (!task) throw ElioError.notFound('Task not found')
    return { task }
  })
  .handle(async ({ db, req, task }) => {
    await db.task.update(req.body, { id: task.id })
    return { ...task, ...req.body }
  })

api.delete('/tasks/:id')
  .auth()
  .handle(async ({ db, req, user }) => {
    const result = await db.task.delete({ id: req.params.id, user_id: user.id })
    if (result.affectedRows === 0) throw ElioError.notFound()
    return { deleted: true }
  })

// Admin-only
api.get('/admin/users')
  .auth()
  .permission('admin')
  .handle(async ({ db }) => db.user.find({}))

// Email example
api.post('/invite')
  .auth()
  .handle(async ({ mailer, input, user }) => {
    if (mailer) {
      await mailer.sendTemplatedEmail(input.email, 'invite.ejs', 'You are invited', {
        invitedBy: user.name,
      })
    }
    return { invited: true }
  })

await api.start()
```
