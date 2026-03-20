/**
 * Elio Framework – Example
 *
 * Demonstrates the framework philosophy:
 *   - ElioModel + ElioField (no Joi)
 *   - model.fields("public") for field groups
 *   - model.validate("create", body) for native validation
 *   - ElioRoute full pipeline (.auth, .permission, .before, .handle, .after)
 *   - ElioError / ElioResponse auto-wrapping
 *   - findPaginated + elioPaginatedResponse
 */

import { ElioApi, ElioModel, ElioField, ElioError, elioPaginatedResponse } from '../index.js'
import { ElioUser } from '../models/ElioUser.js';

// ─── API ──────────────────────────────────────────────────────────────────────
const api = new ElioApi({
  name: "👻 ElioApi 👻",
  db: {
    host: '127.0.0.1',
    user: 'elio_test_user',
    password: 'elio_test_password',
    database: 'elio_test',
    port: 3306,
    sync: true,
  }
})

// ─── Models ───────────────────────────────────────────────────────────────────

const User = new ElioModel("user", {
  ...ElioModel.User,               // name (public), email (public), phone (private), role (public)
  age: ElioField.number().public(),
})

const Task = new ElioModel("task", {
  title: ElioField.string().required().public(),
  description: ElioField.string().optional().public(),
  completed: ElioField.boolean().default(false).public(),
  user_id: ElioField.string().public(),
})

api.model(User)
api.model(Task)


// ─── Custom model class (extensible) ─────────────────────────────────────────

class MyUser extends ElioUser {
  get isAdult() {
    return this.age >= 18
  }
}


// ─── Routes ───────────────────────────────────────────────────────────────────

// Create a task — ElioField map passed to .input() directly
api.post("/tasks")
  .auth()
  .input(Task.fields("public"))         // ← ElioField map, native validation
  .handle(async ({ db, user, input }) => {
    return db.task.insert({ ...input, user_id: user.id })
  })

// Paginated task list
api.get("/tasks")
  .auth()
  .handle(async ({ db, req }) => {
    const page = Number(req.query.page) || 1
    const { rows, pagination } = await db.task.findPaginated({}, { page, elementsPerPage: 10 })
    return elioPaginatedResponse(rows, pagination)
  })

// Admin-only route
api.get("/admin/users")
  .auth()
  .permission("admin")
  .handle(async ({ db }) => {
    return db.user.find({})
  })

// .before() hook — inject derived data into ctx
api.get("/tasks/:id")
  .auth()
  .before(async ({ db, req }) => {
    const task = await db.task.findOne({ id: req.params.id })
    if (!task) throw ElioError.notFound("Task not found")
    return { task }
  })
  .handle(async ({ task, user }) => {
    if (task.user_id !== user.id) throw ElioError.forbidden()
    return task
  })

// Protected route — using ElioRoute pipeline (not api.app.get)
api.get("/protected")
  .auth()
  .handle(async ({ user, db }) => {
    const fullUser = new MyUser(await db.user.findOne({ id: user.id }))
    return { isAdult: fullUser.isAdult, user: fullUser.with('email', 'age') }
  })

// ElioError demo
api.get("/demo/not-found").handle(async () => {
  throw ElioError.notFound("This resource doesn't exist")
})

// Seed a user (dev only)
api.get("/seed-user").handle(async ({ db }) => {
  const email = "test@example.com"
  const password = "Password123"
  const { salt, hash } = api._hashPassword(password)

  const userId = "test-user-id"
  try { await db.user.delete({ email }) } catch { }
  try { await db.user_passwords.delete({ user_id: userId }) } catch { }

  await db.user.insert({ id: userId, email, role: 'user', age: 30, name: 'Test User', phone: '000000000' })
  await db.user_passwords.insert({ id: "test-pwd-id", user_id: userId, password: hash, salt })

  return { msg: "User seeded with Password123" }
})


api.start()