import jwt from "jsonwebtoken";

const JWT_TIMEOUT = process.env.JWT_TIMEOUT || 17280; // 12 days default
const JWT_SECRET = process.env.JWT_SECRET || "s3cr3tJWT_d3f4ult"; // Fallback secret

/**
 * Signs user data into a JWT payload
 * @param {Object} data 
 * @param {Object} config - Optional specific config to override secret/timeout
 * @returns {string} token
 */
export function jwtSign(data, config = {}) {
  const secret = config.JWT_SECRET || JWT_SECRET;
  const timeout = config.JWT_TIMEOUT || JWT_TIMEOUT;
  return jwt.sign(data, secret, { expiresIn: timeout });
}

/**
 * Decodes and verifies a JWT token
 * @param {string} token 
 * @param {Object} config - Optional specific config to override secret
 * @returns {Object|undefined} Decoded data
 */
export function unzipJWT(token, config = {}) {
  if (!token) return undefined;
  const secret = config.JWT_SECRET || JWT_SECRET;
  try {
    return jwt.verify(token, secret);
  } catch (err) {
    return undefined;
  }
}
