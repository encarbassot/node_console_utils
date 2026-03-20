/**
 * ElioError – Shared isomorphic error class.
 *
 * Used for structured, predictable errors across the entire stack.
 * Supports field-level errors (for form validation) and general errors
 * (for global notifications / toasts).
 *
 * Usage:
 *   throw new ElioError("VALIDATION_ERROR", "Validation failed", {
 *     fields: { email: "Invalid email" },
 *     general: ["This email is already taken"]
 *   })
 *
 *   throw ElioError.notFound("User not found")
 *   throw ElioError.unauthorized()
 */
export default class ElioError extends Error {

  // ─── Predefined Codes ─────────────────────────────────────────────────
  static CODES = {
    VALIDATION_ERROR: "VALIDATION_ERROR",
    NOT_FOUND:        "NOT_FOUND",
    UNAUTHORIZED:     "UNAUTHORIZED",
    FORBIDDEN:        "FORBIDDEN",
    CONFLICT:         "CONFLICT",
    INTERNAL_ERROR:   "INTERNAL_ERROR",
    BAD_REQUEST:      "BAD_REQUEST",
    NO_EMAIL_SENT:    "NO_EMAIL_SENT",
  };

  /**
   * @param {string} code       – One of ElioError.CODES or any string.
   * @param {string} message    – Human-readable message.
   * @param {Object} [details]  – { fields?: Object, general?: string[] }
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = "ElioError";
    this.code = code;
    this.fields  = details?.fields  || null;   // { fieldName: errorMessage }
    this.general = details?.general || null;   // [errorMessage, ...]
    this.httpStatus = ElioError._statusForCode(code);
  }

  // ─── Static Factories ─────────────────────────────────────────────────

  static validationError(fields = {}, message = "Validation failed") {
    return new ElioError("VALIDATION_ERROR", message, { fields });
  }

  static notFound(message = "Not found") {
    return new ElioError("NOT_FOUND", message);
  }

  static unauthorized(message = "Unauthorized") {
    return new ElioError("UNAUTHORIZED", message);
  }

  static forbidden(message = "Forbidden") {
    return new ElioError("FORBIDDEN", message);
  }

  static conflict(message = "Conflict", general) {
    return new ElioError("CONFLICT", message, { general: general ? [general] : null });
  }

  static badRequest(message = "Bad request") {
    return new ElioError("BAD_REQUEST", message);
  }

  static internal(message = "Internal server error") {
    return new ElioError("INTERNAL_ERROR", message);
  }

  // ─── Serialization ────────────────────────────────────────────────────

  /**
   * Returns a JSON-safe object for API responses.
   * Matches the philosophy error structure:
   *   { fields: { fieldName: msg }, general: [msg, ...] }
   */
  toJSON() {
    const error = {};
    if (this.fields)  error.fields  = this.fields;
    if (this.general) error.general = this.general;
    if (!this.fields && !this.general) error.general = [this.message];
    return error;
  }

  // ─── Internal Helpers ─────────────────────────────────────────────────

  static _statusForCode(code) {
    const map = {
      VALIDATION_ERROR: 400,
      BAD_REQUEST:      400,
      UNAUTHORIZED:     401,
      FORBIDDEN:        403,
      NOT_FOUND:        404,
      CONFLICT:         409,
      NO_EMAIL_SENT:    500,
      INTERNAL_ERROR:   500,
    };
    return map[code] || 500;
  }
}

export { ElioError };
