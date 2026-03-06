import express from 'express'

class ElioApi {
  constructor(config = {}) {
    this.config = Object.assign({ port: 3000, host: '0.0.0.0', json: true, requestManager: true }, config)
    this.app = express()
    this.server = null
    this.db = null

    if (this.config.json) this.app.use(express.json())

    // try to load optional requestManager middleware from bundle
    if (this.config.requestManager) {
      import('./elio-express-bundle/index.js').then((mod) => {
        const rm = mod.requestManager || mod.default?.requestManager
        if (typeof rm === 'function') {
          try { this.app.use(rm()) } catch (e) { /* ignore */ }
        }
      }).catch(() => {})
    }

    if (this.config.db) {
      import('./elio-express-bundle/db/ElioDB.js').then((mod) => {
        const DB = mod.default || mod.ElioDB || mod
        try { this.db = new DB(this.config.db) } catch (e) { /* ignore */ }
      }).catch(() => {})
    }
  }

  use(...args) {
    this.app.use(...args)
    return this
  }

  _wrapHandler(handler) {
    if (typeof handler !== 'function') return handler
    const arity = handler.length
    if (arity <= 1) {
      return async (req, res, next) => {
        const ctx = { req, res, next, db: this.db, config: this.config }
        try {
          const result = await handler(ctx)
          if (res.headersSent) return

          // Boolean false: treat as operation failure and send error
          if (result === false) {
            return res.status(400).json({ ok: false, error: 'Operation failed' })
          }

          // Undefined: don't send anything (handler handled response)
          if (result === undefined) return

          // Otherwise, send returned value
          return res.json(result)
        } catch (err) {
          // Centralized error handling: send 500 with message
          if (res.headersSent) return next(err)
          const payload = { ok: false, error: err?.message || 'Internal error' }
          return res.status(500).json(payload)
        }
      }
    }
    return handler
  }

  get(path, handler) {
    this.app.get(path, this._wrapHandler(handler))
    return this
  }

  post(path, handler) {
    this.app.post(path, this._wrapHandler(handler))
    return this
  }

  put(path, handler) {
    this.app.put(path, this._wrapHandler(handler))
    return this
  }

  delete(path, handler) {
    this.app.delete(path, this._wrapHandler(handler))
    return this
  }

  async start() {
    return new Promise((resolve, reject) => {
      try {
        const { port, host } = this.config
        this.server = this.app.listen(port, host, () => {
          console.log(`ElioApi listening on http://${host}:${port}`)
          resolve(this.server)
        })
      } catch (err) {
        reject(err)
      }
    })
  }

  async close() {
    if (this.server) {
      await new Promise((resolve) => this.server.close(resolve))
      this.server = null
    }
    if (this.db && typeof this.db.close === 'function') {
      await this.db.close()
    }
  }
}

export default ElioApi
export { ElioApi }
