import express from 'express';
import * as elioConsole from './console.js';
import moment from 'moment';

const defaultConfig = {
  port: 3000,
  host: '127.0.0.1',
  json: true,
  name:"ElioApi",
  version: "0.1.0",
  enviroment: "development", // or "production"
}

class ElioApi {
  static console = elioConsole;
  constructor(config = {}) {
    this.config = Object.assign(defaultConfig, config)
    this.app = express()
    if (this.config.json) this.app.use(express.json())
    this.server = null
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

  // Expose express app for user to register routes: api.app.get(...) etc.
  start(callback) {
    
    const { port, host } = this.config
    return new Promise((resolve, reject) => {
      try {
        this.server = this.app.listen(port, host, () => {
          
          elioConsole.createAsciiBox(
              [
                `Version: ${this.config.version}`,
                `Port: ${port}`,
                `Env: ${this.config.enviroment === "development" ? "Development" : "Production"}`
              ],
              {
                title:this.config.name,
                titleColor: "yellow",
                footer: `[${moment().format("DD/MM/DD HH:mm")}]`,
                footerColor: "cyan",
                color:"magenta",
                borderColor:"cyan",
              }
          )
          resolve(this.server)
        })
      } catch (err) {
        reject(err)
      }
    })

  }

  async close() {
    if (!this.server) return
    await new Promise((resolve) => this.server.close(resolve))
    this.server = null
  }
}

export default ElioApi
export { ElioApi }
