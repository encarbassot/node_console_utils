import express from 'express';
import { randomUUID, scryptSync, randomBytes } from 'node:crypto';
import * as elioConsole from './utils/console.js';
import ElioDB from './db/ElioDB.js';
import ElioModel from './db/ElioModel.js';
import { syncSchema } from './db/SchemaSyncer.js';
import moment from 'moment';
import authRouter from "./routes/auth/index.js"
import cookieParser from 'cookie-parser';
import { ElioRoute } from './utils/ElioRoute.js';
import CodeVerificationList from './utils/CodeVerificationList.js';
import ElioError from './utils/ElioError.js';
import ElioResponse from './utils/ElioResponse.js';
import cors from 'cors'


const defaultConfig = {
  port: 3000,
  host: '127.0.0.1',
  json: true,
  name: "ElioApi",
  version: "0.1.0",
  env: "development", // or "production"
  db: null, // { host, user, password, database, port }
  autoHandleAuth: true, // Automatically manages /auth routes & user_passwords
  isProduction: false,
  auth: {
    emailValidation: false
  },
  mailer: null,
  frontendUrl: "localhost:5173"
}

class ElioApi {
  static console = elioConsole;

  constructor(config = {}) {
    this._userDefinedPort = config.port !== undefined // track if user explicitly set port
    this.config = Object.assign({}, defaultConfig, config)
    this.app = express()

    

    // if (this.config.json) this.app.use(express.json())
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
    this.app.use(cookieParser())

    // Inject db + active modules into every request at call-time
    // (this.db and modules may still be null when routes are registered,
    // but will be set by start() before any traffic)
    this.app.use((req, res, next) => {
      req.db = this.db;
      for (const [name, mod] of Object.entries(this._modules)) {
        req[name] = mod;
      }
      next();
    })

    //TODO - CORS should be configurable, not always open to frontendUrl
    this.app.use(cors({
      origin: 'http://localhost:5173',
      credentials: true
    }))

    this.server = null
    this.models = {} // Registry for models: { [name]: schemaObject }
    this.db = null   // ElioDB instance
    this._modules = {} // Optional module instances: { [name]: moduleInstance }

    this.isProduction = this.config.isProduction

    // Single shared CodeVerificationList instance, configured from config.auth
    const authCfg = this.config.auth || {}
    this.codeWaiting = new CodeVerificationList({
      length:  authCfg.codeLength  ?? 6,
      charset: authCfg.codeCharset ?? undefined, // falls back to CHARSET_UPPER_NUM inside class
      expiry:  authCfg.codeExpiry  ?? 20 * 60 * 1000, // 20 min in ms
    })
  }

  _wrapHandler(handler) {
    if (typeof handler !== 'function') return handler
    const arity = handler.length
    if (arity <= 1) {
      return async (req, res, next) => {
        const ctx = { req, res, next, db: this.db, config: this.config, codeWaiting: this.codeWaiting, ...this._modules }
        try {
          const result = await handler(ctx)
          if (res.headersSent) return

          if (result === false) {
            return ElioResponse.sendError(res, ElioError.badRequest('Operation failed'))
          }

          if (result === undefined) return

          // If already an ElioResponse-shaped object, send as-is
          if (result && typeof result === 'object' && 'success' in result) {
            return res.json(result)
          }

          return res.json(ElioResponse.ok(result))
        } catch (err) {
          if (res.headersSent) return next(err)
          if (err instanceof ElioError) return ElioResponse.sendError(res, err)
          console.error('[ElioApi]', err)
          return ElioResponse.sendError(res, ElioError.internal(err?.message || 'Internal error'))
        }
      }
    }
    return handler
  }


  get(path, handler) {
    if (!handler) return new ElioRoute(this, 'get', path, this.app.get.bind(this.app));
    this.app.get(path, this._wrapHandler(handler))
    return this
  }

  post(path, handler) {
    if (!handler) return new ElioRoute(this, 'post', path, this.app.post.bind(this.app));
    this.app.post(path, this._wrapHandler(handler))
    return this
  }

  put(path, handler) {
    if (!handler) return new ElioRoute(this, 'put', path, this.app.put.bind(this.app));
    this.app.put(path, this._wrapHandler(handler))
    return this
  }

  delete(path, handler) {
    if (!handler) return new ElioRoute(this, 'delete', path, this.app.delete.bind(this.app));
    this.app.delete(path, this._wrapHandler(handler))
    return this
  }

  patch(path, handler) {
    if (!handler) return new ElioRoute(this, 'patch', path, this.app.patch.bind(this.app));
    this.app.patch(path, this._wrapHandler(handler))
    return this
  }

  /**
   * Returns a new Express Router enhanced with ElioRoute DX (.input, .end, etc)
   */
  router() {
    const r = express.Router();
    const methods = ['get', 'post', 'put', 'delete', 'patch', 'use'];

    methods.forEach(m => {
      const original = r[m].bind(r);
      r[m] = (path, handler) => {
        // If it's a standard method and no handler, return ElioRoute
        if (m !== 'use' && !handler) {
          return new ElioRoute(this, m, path, original);
        }
        // Otherwise use original with potential wrapping
        return original(path, this._wrapHandler(handler));
      };
    });

    return r;
  }

  /**
   * Registers a model.
   * Accepts either:
   *   - api.model(elioModelInstance)              ← preferred new DX
   *   - api.model('name', { field: 'string' })    ← legacy shorthand
   *
   * @param {ElioModel|string} nameOrModel
   * @param {Object}           [schema]
   */
  model(nameOrModel, schema) {
    let elioModel
    if (nameOrModel instanceof ElioModel) {
      // Pre-built ElioModel passed in directly
      elioModel = nameOrModel
    } else {
      // Legacy: model('name', { field: 'string' })
      elioModel = new ElioModel(nameOrModel, schema)
    }
    this.models[elioModel.name] = elioModel
    return elioModel
  }

  // ─── Module Registration ──────────────────────────────────────────────

  /**
   * Register an optional module.
   * @param {string} name – namespace (e.g. 'mailer')
   * @param {object} instance – module instance with optional init(api)/destroy() methods
   */
  _registerModule(name, instance) {
    this._modules[name] = instance;
    this[name] = instance;
  }

  // Expose express app for user to register routes: api.app.get(...) etc.
  async start(callback) {

    const { port, host } = this.config

    // ── Initialize optional modules ─────────────────────────────────────
    if (this.config.mailer) {
      const { default: ElioMailer } = await import('./modules/ElioMailer.js');
      const mailer = new ElioMailer(this.config.mailer);
      this._registerModule('mailer', mailer);
      if (mailer.init) await mailer.init(this);
      elioConsole.c('green', 'Mailer module initialized.');
    }

    if (this.config.db) {
      try {
        this.db = new ElioDB(this.config.db)

        // Quick connection test before proceeding
        await this.db.query('SELECT 1')

        // Auto-inject Auth tables if flag is enabled
        if (this.config.autoHandleAuth !== false) {
          // We only inject user_passwords if 'user' model exist, to avoid errors if no users are setup
          if (this.models['user']) {
            this.model('user_passwords', {
              user_id: { type: "string", references: "user.id" },
              password: "string",
              salt: { type: "string", default: "" } // Using VARCHAR(255) maps, but making salt accessible
            })
          }
        }

        // Attach collection helpers directly to DB object for easy DX (e.g. ctx.db.users.find())
        for (const modelName of Object.keys(this.models)) {
          const _model = this.models[modelName];
          const _autoUUIDFields = _model
            ? Object.entries(_model._fields).filter(([, f]) => f._autoUUID).map(([k]) => k)
            : [];
          const _injectUUIDs = (item) => {
            if (!_autoUUIDFields.length) return item;
            const result = { ...item };
            for (const key of _autoUUIDFields) {
              if (result[key] == null) result[key] = randomUUID();
            }
            return result;
          };
          this.db[modelName] = {
            find:          (conditions, options) => this.db.find(modelName, conditions, options),
            findOne:       (conditions, options) => this.db.findOne(modelName, conditions, options),
            findPaginated: (conditions, options) => this.db.findPaginated(modelName, conditions, options),
            insert:        (data) => this.db.insert(modelName, Array.isArray(data) ? data.map(_injectUUIDs) : _injectUUIDs(data)),
            update:        (data, conditions, options) => this.db.update(modelName, data, conditions, options),
            delete:        (conditions) => this.db.delete(modelName, conditions)
          }
        }

        if (Object.keys(this.models).length > 0) {
          elioConsole.c("cyan", 'Syncing database schema...')
          // Map ElioModel instances to raw schemas
          const rawSchemas = Object.fromEntries(
            Object.values(this.models).map(m => [m.name, m.schema])
          )
          await syncSchema(this.db, rawSchemas, this.config.db.sync || false)
          elioConsole.c("green", 'Database schema synced successfully.')

          // Execute population queues
          for (const model of Object.values(this.models)) {
            if (model._populateQueue.length > 0) {
              elioConsole.c("cyan", `Populating \`${model.name}\` model...`)
              let insertedCount = 0;
              for (const item of model._populateQueue) {
                // Determine unique keys to check existence
                // Gather fields that are 'unique: true' from schema
                const uniqueFields = Object.keys(model.schema).filter(k => model.schema[k]?.unique === true);

                let exists = false;
                if (uniqueFields.length > 0) {
                  const findConditions = {};
                  let hasCheckableCondition = false;
                  for (const uf of uniqueFields) {
                    if (item[uf] !== undefined) {
                      findConditions[uf] = item[uf];
                      hasCheckableCondition = true;
                    }
                  }
                  if (hasCheckableCondition) {
                    const res = await this.db[model.name].findOne(findConditions);
                    if (res) exists = true;
                  }
                }

                // If no unique fields are defined but there is an ID, check ID
                if (!exists && item.id) {
                  const res = await this.db[model.name].findOne({ id: item.id });
                  if (res) exists = true;
                }

                if (!exists) {
                  item.id = item.id || randomUUID();
                  await this.db[model.name].insert(item);
                  insertedCount++;
                }
              }
              if (insertedCount > 0) elioConsole.c("green", `Inserted ${insertedCount} rows into \`${model.name}\`.`)
            }
          }

          if (this.config.autoHandleAuth !== false && this.models['user']) {
            this._setupAuthRoutes()
          }
        }
      } catch (err) {

        elioConsole.c("yellow", `⚠️  Failed to connect to database:`)
        elioConsole.c("red", `   ${err.message}`)
        elioConsole.c("white", `   Please check your DB configuration. ElioApi will start up without database models.`)
        // Clear db instance so further methods don't break
        this.db = null
      }
    }

    const tryListen = (port) => new Promise((resolve, reject) => {
      const server = this.app.listen(port, host)

      server.on('listening', () => {
        this.server = server

        elioConsole.createAsciiBox(
          [
            `Version: ${this.config.version}`,
            `Port: ${port}`,
            `Env: ${this.config.isProduction ? "Production" : "Development"}`
          ],
          {
            title: this.config.name,
            titleColor: "yellow",
            footer: `[${moment().format("DD/MM/YY HH:mm")}]`,
            footerColor: "cyan",
            color: "magenta",
            borderColor: "cyan",
          }
        )

        if (callback) callback()
        resolve(server)
      })

      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          server.close()
          if (this._userDefinedPort) {
            elioConsole.c("red", `❌ Port ${port} is already in use. Please choose a different port.`)
            reject(err)
          } else {
            elioConsole.c("yellow", `⚠️  Port ${port} is in use, trying ${port + 1}...`)
            resolve(tryListen(port + 1))
          }
        } else {
          console.log("ERR 2", err)
          reject(err)
        }
      })
    })

    return tryListen(port)

  }

  /**
   * Generates a Scrypt Hash and Salt for strong password security
   */
  _hashPassword(password) {
    const salt = randomBytes(16).toString('hex');
    const hash = scryptSync(password, salt, 64).toString('hex');
    return { salt, hash };
  }

  /**
   * Internal Authentications Routes Mapping
   */
  _setupAuthRoutes() {
    this.app.use('/auth', (req, res, next) => {
      req.db = this.db;
      next();
    }, authRouter(this));
  }

  /**
   * Gracefully shuts down the API server and database connection
   */
  async close() {
    if (!this.server) return
    // Destroy optional modules
    for (const mod of Object.values(this._modules)) {
      if (mod.destroy) await mod.destroy();
    }
    if (this.db && this.db.close) await this.db.close()
    await new Promise((resolve) => this.server.close(resolve))
    this.server = null
  }
}

export default ElioApi
export { ElioApi }
