/**
 * ElioResponse – Standard API response wrapper.
 *
 * All ElioApi responses follow this structure:
 *
 * Success:
 *   { success: true,  data: ...,  pagination: null,  error: null }
 *
 * Error:
 *   { success: false, data: null, pagination: null,
 *     error: { fields: {...}, general: [...] } }
 *
 * ElioResponse is a helper namespace (not a class) — you call it
 * as a function and it sends the HTTP response directly, or you use
 * `.build()` to get the plain object.
 *
 * Usage (in route handlers):
 *   return ElioResponse.ok(data)
 *   return ElioResponse.ok(rows, pagination)
 *   throw new ElioError("NOT_FOUND", "User not found")   ← caught by route
 */
import ElioError from './ElioError.js';

export default class ElioResponse {

  // ─── Success ──────────────────────────────────────────────────────────

  /**
   * Build a standard success response object.
   * @param {*}                data       – Response payload.
   * @param {ElioPagination|null} [pagination] – Optional pagination metadata.
   * @returns {Object}
   */
  static ok(data = null, pagination = null) {
    return {
      success:    true,
      data,
      pagination: pagination ? (typeof pagination.toJSON === "function" ? pagination.toJSON() : pagination) : null,
      error:      null,
    };
  }

  // ─── Error ────────────────────────────────────────────────────────────

  /**
   * Build a standard error response object.
   * @param {ElioError|string} errorOrCode  – ElioError instance or code string.
   * @param {string}           [message]   – Used when passing a raw code string.
   * @param {Object}           [details]   – { fields?, general? }
   * @returns {Object}
   */
  static error(errorOrCode, message, details = {}) {
    let error;

    if (errorOrCode instanceof ElioError) {
      error = errorOrCode;
    } else {
      error = new ElioError(errorOrCode || "INTERNAL_ERROR", message || "An error occurred", details);
    }

    return {
      success:    false,
      data:       null,
      pagination: null,
      error:      error.toJSON(),
    };
  }

  // ─── Express Responder ────────────────────────────────────────────────

  /**
   * Send an ElioError as an HTTP response via an Express `res` object.
   * @param {Object}    res   – Express response.
   * @param {ElioError} error – The error to send.
   */
  static sendError(res, error) {
    const statusCode = error instanceof ElioError ? error.httpStatus : 500;
    return res.status(statusCode).json(ElioResponse.error(error));
  }

  /**
   * Automatically wraps a handler result:
   *   - ElioError → error response
   *   - anything else → success response
   *
   * @param {Object} res    – Express response.
   * @param {*}      result – Handler return value.
   * @param {*}      [pagination] – Optional pagination.
   */
  static send(res, result, pagination = null) {
    if (result instanceof ElioError) {
      return ElioResponse.sendError(res, result);
    }
    return res.json(ElioResponse.ok(result, pagination));
  }
}

export { ElioResponse };
