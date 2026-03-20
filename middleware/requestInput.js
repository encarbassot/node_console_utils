import ElioError from '../utils/ElioError.js';
import ElioResponse from '../utils/ElioResponse.js';
import ElioField from '../db/ElioField.js';

/**
 * Middleware: Validates request body.
 *
 * Accepts either:
 *   - A map of ElioField instances: { fieldName: ElioField }
 *     → Native ElioField validation (no Joi)
 *   - A Joi schema (legacy / backward compat)
 *     → Joi validation
 *
 * On success, attaches sanitized body to req.value.
 * On failure, sends ElioResponse.error("VALIDATION_ERROR").
 *
 * @param {Object} schema – ElioField map or Joi schema.
 */
export function input(schema) {
  // Detect ElioField map vs Joi schema
  const isElioFieldMap = schema
    && typeof schema === "object"
    && typeof schema.validate !== "function"  // Joi schemas have .validate()
    && Object.values(schema).some(v => v instanceof ElioField);

  return (req, res, next) => {

    const body = req.body || {};

    // ── ElioField native validation ──────────────────────────────────────
    if (isElioFieldMap) {
      const { value, errors } = ElioField.validateBody(schema, body);

      if (errors) {
        const err = ElioError.validationError(errors, "Validation failed");
        return ElioResponse.sendError(res, err);
      }

      req.value = value;
      return next();
    }

    // ── Joi legacy validation ────────────────────────────────────────────
    if (schema && typeof schema.validate === "function") {
      if (!req.is('application/json') && !req.is('application/x-www-form-urlencoded')) {
        return ElioResponse.sendError(res, ElioError.badRequest("Invalid Content-Type"));
      }

      const { error, value } = schema.validate(body, { abortEarly: false, stripUnknown: true });

      if (error) {
        const fields = {};
        error.details.forEach(d => {
          const key = d.path[0] || "_root";
          fields[key] = d.message;
        });
        return ElioResponse.sendError(res, ElioError.validationError(fields, "Validation failed"));
      }

      req.value = value;
      return next();
    }

    // No schema → pass through
    req.value = body;
    next();
  };
}
