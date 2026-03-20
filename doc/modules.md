# ElioApi Module System

## Philosophy

Every module in ElioApi is **optional** and **standalone**. The framework works with zero modules — each one activates only when its configuration key is provided.

```js
// Full-featured setup
const api = new ElioApi({
  db: { host, user, password, database },
  mailer: { host, port, user, pass, from },
  auth: { emailValidation: true },
})

// Minimal setup — no DB, no mailer, just HTTP
const api = new ElioApi({ port: 3000 })
```

Both configurations are valid. The framework never crashes because a module is missing.

---

## Module Contract

A module is a class or object with the following shape:

| Property            | Type       | Required | Description                                       |
|---------------------|------------|----------|---------------------------------------------------|
| `init(api)`         | `function` | Optional | Called during `api.start()`. Receives the api instance. |
| `destroy()`         | `function` | Optional | Called during `api.close()`. Cleanup resources.   |

Modules are activated by their config key:

- `config.db` → ElioDB database module
- `config.mailer` → ElioMailer email module
- (future) `config.storage` → file storage module
- (future) `config.cache` → caching module

---

## Accessing Modules

### In route handlers (via context)

Every active module is injected into the route handler context:

```js
api.post('/invite')
  .auth()
  .handle(async ({ db, mailer, user, input }) => {
    const invite = await db.invites.insert({ ...input, user_id: user.id })
    
    // mailer is available if configured, undefined otherwise
    if (mailer) {
      await mailer.sendTemplatedEmail(
        input.email,
        'invite.ejs',
        'You are invited!',
        { name: user.name, link: '...' }
      )
    }
    
    return invite
  })
```

### On the api instance

```js
api.mailer.sendEmail(...)   // direct access
api.db.users.find({})       // database access
```

---

## Built-in Modules

### ElioDB (config key: `db`)

MySQL ORM with auto-schema sync. See the main docs.

### ElioMailer (config key: `mailer`)

Email module with templating, queue, retry, and rate limiting.

**Config:**
```js
{
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  user: 'you@gmail.com',
  pass: 'app-password',
  from: '"My App" <you@gmail.com>',
  templatesDir: './emails',    // path to your .ejs templates
  renderer: null,              // custom: (path, data) => html
  maxPerMinute: 60,            // rate limit (0 = unlimited)
  retries: 3,                  // max retry attempts
}
```

**Methods:**
```js
// Send immediately
await mailer.sendEmail(to, subject, text, html?, options?)
await mailer.sendTemplatedEmail(to, template, subject, data, options?)

// Queue for batch sending
mailer.queue({ to, subject, text, html?, template?, data?, options? })
const results = await mailer.flush()
// → { sent: 5, failed: 1, errors: [...] }
```

**Custom renderer:**
```js
// Use Handlebars instead of EJS
import Handlebars from 'handlebars'
import fs from 'fs'

new ElioApi({
  mailer: {
    host: '...',
    renderer: (templatePath, data) => {
      const source = fs.readFileSync(templatePath, 'utf8')
      return Handlebars.compile(source)(data)
    }
  }
})
```

---

## Creating Custom Modules

```js
class MyModule {
  constructor(config) {
    this.config = config
  }

  async init(api) {
    // Called during api.start()
    // Access api.db, api.config, etc.
  }

  async destroy() {
    // Called during api.close()
    // Clean up connections, timers, etc.
  }
}

// Register manually:
const mod = new MyModule(config)
api._registerModule('myModule', mod)

// Then use in handlers:
api.get('/test').handle(({ myModule }) => { ... })
```

---

## Design Rules

1. **No module is essential.** You can build an entire API without ElioModel, ElioField, ElioDB, or ElioMailer. Define routes with plain Express if you want.

2. **No hard dependencies between modules.** The mailer doesn't require the DB. Auth works without the mailer (verification codes are logged to console as fallback).

3. **Graceful degradation.** If a module's config is missing, `ctx.moduleName` is simply `undefined`. Check before using:
   ```js
   if (mailer) await mailer.sendEmail(...)
   ```

4. **Zero-cost when unused.** Modules that aren't configured are never imported or initialized. ElioMailer uses dynamic `import()` so nodemailer isn't loaded unless mailer config is present.
