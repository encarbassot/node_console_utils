import crypto, { scryptSync } from "node:crypto";
import { jwtSign } from "../utils/jwt.js";

export class ElioUser {
  /**
   * @param {Object} userData       - Public user fields (id, name, email, phone, ...)
   * @param {Object|null} pwdData   - { password: hash, salt } — can come from DB row or signup
   */
  constructor(userData, pwdData = null) {
    // Separate password/salt out of userData so they never land on public `this`
    const { password, salt, ...publicData } = userData;
    Object.assign(this, publicData);

    // Resolve password hash + salt from whichever source provided them
    const resolvedHash = (pwdData?.password) ?? password;
    const resolvedSalt = (pwdData?.salt) ?? salt;

    if (resolvedHash !== undefined) {
      Object.defineProperty(this, '_passwordHash', { value: resolvedHash, writable: true, configurable: true, enumerable: false });
    }
    if (resolvedSalt !== undefined) {
      Object.defineProperty(this, '_salt', { value: resolvedSalt, writable: true, configurable: true, enumerable: false });
    }
  }

  /**
   * Verifies a plain text password against the stored hashed password.
   * @param {string} plainPassword 
   * @returns {boolean}
   */
  verifyPassword(plainPassword) {
    if (!this._passwordHash || !this._salt) return false;
    const checkHash = scryptSync(plainPassword, this._salt, 64).toString('hex');
    return checkHash === this._passwordHash;
  }

  /**
   * Signs a fresh JWT token for this user and populates this.jwt
   * @param {Object} config optional configuration options
   * @returns {string} The signed JWT
   */
  signJWT(config = {}) {
    if (!this.id) throw new Error("Cannot sign JWT: User object missing 'id'");
    this.jwt = jwtSign({ id: this.id }, config);
    return this.jwt;
  }

  /**
   * Persists the user (and optionally their password) to the database.
   * Uses two-table strategy by default: `userTable` for public data, `passwordTable` for credentials.
   * @param {Object} db             ElioDB instance
   * @param {string} userTable      Target table for public user data (default: "user")
   * @param {string|null} passwordTable  Target table for credentials (default: "user_passwords"). Pass null to use single-table.
   */
  async store(db, userTable = "user", passwordTable = "user_passwords") {
    if (!this.id) this.id = crypto.randomUUID();
    const pwdId = crypto.randomUUID()

    if (!passwordTable) {
      // Single-table mode: include credentials inline
      await db.insert(userTable, { ...this, password: this._passwordHash, salt: this._salt });
    } else {
      // Two-table mode: split credentials into separate table
      await db.insert(userTable, { ...this });
      await db.insert(passwordTable, { id: pwdId, user_id: this.id, password: this._passwordHash, salt: this._salt });
    }
  }

  /**
   * Safe helper to extract only specific whitelisted fields from the user object.
   * Always includes `id`.
   * @param  {...string} keys 
   * @returns {Object} Extracted data
   */
  with(...keys) {
    const result = { id: this.id };
    for (const key of keys) {
      if (this[key] !== undefined) {
        result[key] = this[key];
      }
    }
    return result;
  }
}
