import { input as inputMiddleware } from '../middleware/requestInput.js';
import jwtVerify from '../middleware/jwtVerify.js';
import ElioError from './ElioError.js';
import ElioResponse from './ElioResponse.js';
import ElioField from '../db/ElioField.js';

/**
 * ElioRoute – Fluent middleware chain builder for API routes.
 *
 * Full pipeline:
 *   .auth()           → verify JWT, inject ctx.user
 *   .permission(role) → check user role / group
 *   .input(schema)    → validate request body (Joi schema or ElioField group)
 *   .before(fn)       → pre-handler hook, can inject ctx properties
 *   .handle(fn)       → main route logic (alias: .end())
 *   .after(fn)        → post-handler hook, receives ctx.result
 *
 * Usage:
 *   api.post("/bikes")
 *     .auth()
 *     .input(BikeModel.joiSchema("create"))
 *     .before(async ({ db, user }) => ({ company: await db.company.findOne({ id: user.company_id }) }))
 *     .handle(async ({ db, input, user, company }) => {
 *       return db.bike.insert({ ...input, owner: user.id, company_id: company.id })
 *     })
 */
export class ElioRoute {
  constructor(api, method, path, registerFn) {
    this.api = api;
    this.method = method;
    this.path = path;
    this.registerFn = registerFn;
    this._stack = [];          // Express middleware stack
    this._beforeHooks = [];    // context-injecting pre-hooks
    this._afterHooks = [];     // post-handler hooks
    this._hasAuth = false;
    this._requiredPermission = null;
  }

  // ─── Pipeline Methods ─────────────────────────────────────────────────

  /**
   * Verify JWT and inject `ctx.user`.
   * Any request without a valid token gets a 401 UNAUTHORIZED response.
   */
  auth() {
    this._hasAuth = true;
    this._stack.push(jwtVerify());
    return this;
  }

  /**
   * Check that the authenticated user has the required role.
   * Must be called after .auth().
   *
   * Supports two modes:
   *
   * 1. Global (default) — checks user.role directly:
   *      .permission("admin")
   *      .permission(["admin", "manager"])
   *
   * 2. Workspace-scoped — checks per-workspace role from workspace_members:
   *      .permission("admin",   { workspace: true })
   *      .permission("manager", { workspace: true })
   *
   *    workspace_id is extracted from req.params → req.body → req.query.
   *    On success, req.membership is attached to req for downstream handlers.
   *    Role hierarchy: owner(5) > admin(4) > manager(3) > worker(2) > viewer(1)
   *
   * @param {string|string[]} role    – Minimum required role
   * @param {{ workspace?: boolean }} options
   */
  permission(role, options = {}) {
    this._requiredPermission = role;

    if (options.workspace) {
      // ── Workspace-scoped permission check ─────────────────────────────────
      const ROLE_WEIGHTS = { owner: 5, admin: 4, manager: 3, worker: 2, viewer: 1 };

      this._stack.push(async (req, res, next) => {
        try {
          const user = req.user;
          if (!user) return ElioResponse.sendError(res, ElioError.unauthorized());

          const workspace_id =
            req.params?.workspace_id ||
            req.body?.workspace_id ||
            req.query?.workspace_id;

          if (!workspace_id) {
            return ElioResponse.sendError(res, ElioError.badRequest("workspace_id is required"));
          }

          const db = req.db;
          const membership = await db.workspace_member.findOne({ user_id: user.id, workspace_id });

          if (!membership) {
            return ElioResponse.sendError(res, ElioError.forbidden("You are not a member of this workspace"));
          }

          const required = Array.isArray(role) ? role : [role];
          const userWeight = ROLE_WEIGHTS[membership.role] ?? 0;
          const hasPermission = required.some(r => userWeight >= (ROLE_WEIGHTS[r] ?? Infinity));

          if (!hasPermission) {
            return ElioResponse.sendError(res, ElioError.forbidden(`Requires role: ${required.join(" or ")} (or higher)`));
          }

          // Attach membership to req so handlers can access it via ctx
          req.membership = membership;
          next();
        } catch (err) {
          return ElioResponse.sendError(res, ElioError.internal(err?.message));
        }
      });
    } else {
      // ── Global role check (original behaviour) ─────────────────────────────
      this._stack.push((req, res, next) => {
        const user = req.user;
        if (!user) {
          return ElioResponse.sendError(res, ElioError.unauthorized());
        }
        const roles = Array.isArray(role) ? role : [role];
        if (!roles.includes(user.role)) {
          return ElioResponse.sendError(res, ElioError.forbidden(`Requires role: ${roles.join(" or ")}`));
        }
        next();
      });
    }

    return this;
  }

  /**
   * Validate request body.
   *
   * Accepts:
   *   - A map of ElioField instances: model.fields("create")  ← preferred
   *   - A Joi schema                                           ← legacy compat
   *
   * @param {Object} schema – ElioField map OR Joi schema.
   */
  input(schema) {
    this._stack.push(inputMiddleware(schema));
    return this;
  }

  /**
   * Add a pre-handler hook. The return value is merged into ctx.
   *
   * @param {Function} fn – async fn(ctx) → Object|void
   */
  before(fn) {
    this._beforeHooks.push(fn);
    return this;
  }

  /**
   * Main route handler. Auto-wraps return value in ElioResponse.ok().
   * ElioError throws are caught and sent as ElioResponse.error().
   *
   * Alias: .end()
   *
   * @param {Function} handler – async fn(ctx) → data
   */
  handle(handler) {
    const finalHandler = async (req, res, next) => {
      const db = req.db || this.api.db;

      // Build initial context
      let ctx = {
        req,
        res,
        next,
        db,
        user:         req.user || null,
        membership:   req.membership || null,
        input:        req.value || null,
        config:       this.api.config,
        codeWaiting:  this.api.codeWaiting,
        api:          this.api,
      };

      try {
        // Run before hooks, merge their return values into ctx
        for (const hook of this._beforeHooks) {
          const extra = await hook(ctx);
          if (extra && typeof extra === "object") {
            ctx = { ...ctx, ...extra };
          }
        }

        // Main handler
        const result = await handler(ctx);

        // Already sent directly (e.g. via res.json() or res.redirect())
        if (res.headersSent) return;

        // Handler explicitly returned false → generic operation failure
        if (result === false) {
          return ElioResponse.sendError(res, ElioError.badRequest("Operation failed"));
        }

        // Handler returned undefined → handler handled response itself
        if (result === undefined) return;

        // Run after hooks (receive result, can modify it)
        let finalResult = result;
        for (const hook of this._afterHooks) {
          const modified = await hook({ ...ctx, result: finalResult });
          if (modified !== undefined) finalResult = modified;
        }

        // Detect pagination in result: if handler returns { data, pagination }
        if (finalResult && typeof finalResult === "object" && finalResult._elioWrapped) {
          return res.json(finalResult);
        }

        // Auto-wrap success
        return res.json(ElioResponse.ok(finalResult));

      } catch (err) {
        if (res.headersSent) return next(err);

        if (err instanceof ElioError) {
          return ElioResponse.sendError(res, err);
        }

        // Unexpected errors → 500
        console.error(`[ElioRoute ${this.method.toUpperCase()} ${this.path}]:`, err);
        return ElioResponse.sendError(res, ElioError.internal(err?.message || "Internal error"));
      }
    };

    // Register route with the full middleware stack + final handler
    this.registerFn(this.path, ...this._stack, finalHandler);

    return this.api;
  }

  /**
   * Add a post-handler hook.
   * @param {Function} fn – async fn(ctx) → data|void (where ctx.result is available)
   */
  after(fn) {
    this._afterHooks.push(fn);
    return this;
  }

  /** Backward-compat alias for .handle() */
  end(handler) {
    return this.handle(handler);
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Wraps data + pagination so ElioRoute knows it's already structured.
 * Use this in your handler when returning paginated data:
 *
 *   return elioPaginatedResponse(rows, pagination)
 */
export function elioPaginatedResponse(data, pagination) {
  return {
    _elioWrapped: true,
    ...ElioResponse.ok(data, pagination),
  };
}
