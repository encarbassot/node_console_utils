import { randomBytes, timingSafeEqual } from 'node:crypto'

// ─── Built-in charsets ───────────────────────────────────────────────────────
export const CHARSET_UPPER          = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const CHARSET_UPPER_NUM      = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
export const CHARSET_ALPHA_NUM      = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/**
 * Generates a random verification code from the given charset using
 * cryptographically secure randomness.
 * To avoid modulo bias, values >= (256 - 256 % charsetLen) are discarded.
 *
 * @param {number} length
 * @param {string} charset
 * @returns {string}
 */
function generateCode(length, charset) {
  const charsetLen = charset.length
  // max value that avoids modulo bias
  const maxUnbiased = 256 - (256 % charsetLen)
  let result = ''
  while (result.length < length) {
    const byte = randomBytes(1)[0]
    if (byte < maxUnbiased) {
      result += charset[byte % charsetLen]
    }
  }
  return result
}

/**
 * Timing-safe string comparison to avoid timing attacks on code verification.
 * Both strings are padded/truncated to a fixed length before comparison so
 * the function always takes the same time regardless of early match.
 */
function timingSafeEqual_str(a, b) {
  // Use a fixed size of 128 bytes — covers any reasonable code length
  const SIZE = 128
  const bufA = Buffer.alloc(SIZE)
  const bufB = Buffer.alloc(SIZE)
  bufA.write(a, 0, SIZE, 'utf8')
  bufB.write(b, 0, SIZE, 'utf8')
  return timingSafeEqual(bufA, bufB)
}


/**
 * In-memory list of pending verification codes.
 *
 * Config options:
 *   length      {number}  Code length                        (default: 6)
 *   charset     {string}  Characters to sample from          (default: CHARSET_UPPER_NUM)
 *   expiry      {number}  Code TTL in milliseconds           (default: 20 * 60 * 1000 = 20 min)
 *   maxTries    {number}  Max collision retries before growing length (default: 20)
 *   sanitizeInterval {number} How often to sweep expired codes in ms (default: expiry * 10)
 */
export default class CodeVerificationList {
  constructor(options = {}) {
    this.length   = options.length  ?? 6
    this.charset  = options.charset ?? CHARSET_UPPER_NUM
    this.expiry   = options.expiry  ?? 20 * 60 * 1000   // 20 minutes in ms
    this.maxTries = options.maxTries ?? 20

    /** @type {Map<string, {data: any, code: string, timestamp: number}>} */
    this.list = new Map()

    // Periodic sweep of expired entries
    const sweepInterval = options.sanitizeInterval ?? this.expiry * 10
    this._timer = setInterval(() => this.sanitize(), sweepInterval)
    // Don't keep the Node process alive just for cleanup
    if (this._timer.unref) this._timer.unref()
  }

  /**
   * Push a pending verification for `data` (must have an `id` field, or pass id as second arg).
   * If the id already has an unexpired entry, refreshes its timestamp and returns the same code
   * (prevents code-farming by rapid re-requests).
   *
   * @param {string|Object} data   Object with `.id`, or a plain string id
   * @param {string}        [id]   Override the id extracted from data
   * @returns {{ data, code, timestamp }}
   */
  push(data, id = undefined) {
    const _id = id ?? (typeof data === 'string' ? data : data.id)
    if (!_id) throw new Error('CodeVerificationList.push: data must have an id field')

    const existing = this.list.get(_id)
    if (existing && !this._isExpired(existing)) {
      // Refresh timestamp so the window resets — prevents reuse attacks
      existing.timestamp = Date.now()
      return existing
    }

    const code = this._generateUnique()
    const obj  = { data, code, timestamp: Date.now() }
    this.list.set(_id, obj)
    return obj
  }

  /**
   * Verify a code for a given id / data object.
   * Deletes the entry on success (single-use).
   * Returns the stored entry on success, or null on failure/expiry.
   *
   * @param {string}        code
   * @param {string|Object} data   Same form as push()
   * @param {string}        [id]   Override id
   * @returns {{ data, code, timestamp } | null}
   */
  check(code, data, id = undefined) {
    const _id   = id ?? (typeof data === 'string' ? data : data.id)
    const found = this.list.get(_id)

    if (!found) return null
    if (this._isExpired(found)) {
      this.list.delete(_id)
      return null
    }

    // Timing-safe comparison prevents brute-force timing attacks
    if (!timingSafeEqual_str(code, found.code)) return null

    this.list.delete(_id)  // Single-use: remove after successful verification
    return found
  }

  /**
   * Remove a pending code manually (e.g. on user deletion)
   */
  remove(data, id = undefined) {
    const _id = id ?? (typeof data === 'string' ? data : data.id)
    this.list.delete(_id)
  }

  /**
   * Sweep entries that are older than 10× the expiry window.
   * Called automatically on a timer; also safe to call manually.
   */
  sanitize() {
    const cutoff = Date.now() - this.expiry * 10
    for (const [id, entry] of this.list.entries()) {
      if (entry.timestamp < cutoff) this.list.delete(id)
    }
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  _isExpired(entry) {
    return Date.now() - entry.timestamp > this.expiry
  }

  /**
   * Generate a code that isn't already in use, growing the length if
   * collisions keep happening (very unlikely at normal list sizes).
   */
  _generateUnique() {
    const existingCodes = new Set([...this.list.values()].map(e => e.code))
    let len   = this.length
    let tries = 0
    let code

    do {
      tries++
      if (tries > this.maxTries) {
        // Too many collisions at this length — grow by 1 and reset counter
        len++
        tries = 0
      }
      code = generateCode(len, this.charset)
    } while (existingCodes.has(code))

    return code
  }
}
