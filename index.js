/**
 * @file Entry point for the Elio Express Bundle.
 * @module elio-express-bundle
 */

import { requestTryCatch } from "./utils/requestTryCatch.js";
import { ERROR, sendResBAD, requestManager, CustomError } from "./utils/requestManager.js";
import { jwtVerify, jwtSign, unzipJWT, db_getUserByJWT } from "./utils/jwt.js";
import { permissions, PERMISSIONS, getRolesEqualOrLower } from "./utils/permissions.js";
import { validateRequest } from "./middleware/validateRequest.js";
import CodeVerificationList from "./utils/CodeVerificationList.js"; 
import ElioDB from "./db/ElioDB.js";
import { paginateQuery } from "./db/pagination.js";
import { ElioMailer } from "./classes/ElioMailer.js";
import { BORDERS_SIMPLE, BORDERS_FINE, BORDERS_SPACE, c, createAsciiBox, createAsciiTable, createHorizontalAsciiLine} from "./consoleUtils/beautyConsole.js"

// Models
export * from './models/index.js';

// Classes
export * from './classes/index.js';

// Utils
export * from './utils/index.js';

export {
  /**
   * @global
   * @constant {object} ERROR - Standardized error codes and messages for API responses.
   * @description Provides a consistent set of error definitions used across the application.
   */
  ERROR,
  /**
   * @function sendResBAD
   * @description Sends a standardized bad (error) response to the client.
   * @param {object} res - Express response object.
   * @param {object} err - An error object, typically from the ERROR constant.
   * @param {any} [more] - Additional data to include in the error response.
   */
  sendResBAD,
  /**
   * @function requestManager
   * @description Express middleware to attach custom response methods (sendOk, sendBad, catch) and a body data validator to the request and response objects.
   * @returns {Function} Express middleware.
   */
  requestManager,
  /**
   * @class CustomError
   * @augments Error
   * @description A custom error class for standardized error handling within the application.
   */
  CustomError,

  /**
   * @function requestTryCatch
   * @description Wraps an asynchronous route handler with try-catch logic, handling errors and sending standardized responses.
   * @param {Function} handler - The original asynchronous route handler function.
   * @returns {Function} An Express middleware with error handling.
   */
  requestTryCatch,

  /**
   * @function jwtVerify
   * @description Express middleware for JWT authentication and verification.
   * @param {Function} [tokenChecker] - Optional function to custom check the JWT payload and token.
   * @returns {Function} Express middleware.
   */
  jwtVerify,
  /**
   * @function jwtSign
   * @description Signs data into a JSON Web Token (JWT).
   * @param {object} data - The payload to be signed into the JWT.
   * @param {object} [config] - Configuration options for JWT signing, e.g., JWT_SECRET, JWT_TIMEOUT.
   * @returns {string} The signed JWT.
   */
  jwtSign,
  /**
   * @function unzipJWT
   * @description Verifies a JWT and extracts its payload.
   * @param {string} token - The JWT string.
   * @returns {object} The decoded JWT payload.
   */
  unzipJWT,
  /**
   * @function db_getUserByJWT
   * @description Retrieves user data from the database based on information in a JWT.
   * @param {object} db - The database instance (e.g., ElioDB).
   * @param {string} token - The JWT string.
   * @returns {object|undefined} The user object or undefined if not found.
   */
  db_getUserByJWT,

  /**
   * @global
   * @constant {object} permissions - Object containing predefined permission levels.
   */
  permissions,
  /**
   * @global
   * @constant {object} PERMISSIONS - Alias for the `permissions` constant.
   */
  PERMISSIONS,
  /**
   * @function getRolesEqualOrLower
   * @description Retrieves a list of roles that are equal to or have lower permission levels than the specified role.
   * @param {string} role - The reference role.
   * @returns {Array<string>} An array of role names.
   */
  getRolesEqualOrLower,

  /**
   * @function validateRequest
   * @description Express middleware for validating incoming request bodies against a Joi schema.
   * @param {object} schema - Joi validation schema.
   * @returns {Function} Express middleware.
   */
  validateRequest,

  /**
   * @class CodeVerificationList
   * @description Manages a list of verification codes for temporary use, e.g., password resets or email confirmations.
   */
  CodeVerificationList,

  /**
   * @function paginateQuery
   * @description Paginates a database query result.
   * @param {object} db - The database instance.
   * @param {string} table - The name of the table to query.
   * @param {object} query - The query object containing filters, page, and limit.
   * @returns {object} An object containing paginated results and pagination metadata.
   */
  paginateQuery,

  /**
   * @global
   * @constant {object} BORDERS_SIMPLE - Simple ASCII border characters.
   */
  BORDERS_SIMPLE, 
  /**
   * @global
   * @constant {object} BORDERS_FINE - Fine ASCII border characters.
   */
  BORDERS_FINE, 
  /**
   * @global
   * @constant {object} BORDERS_SPACE - Space characters for ASCII borders.
   */
  BORDERS_SPACE, 
  /**
   * @function c
   * @description Applies ANSI color codes to a string for console output.
   * @param {string} color - The color name or alias (e.g., 'red', 'g', 'reset').
   * @param {string} [text] - The text to color. If omitted, returns the color code.
   * @returns {string} The colored string or the ANSI color code.
   */
  c, 
  /**
   * @function createAsciiBox
   * @description Creates an ASCII box with optional title, colors, and custom borders.
   * @param {string|Array<string>} text - Multiline text for inside the box.
   * @param {object} options - Configuration options for the box.
   * @returns {string} The rendered ASCII box string.
   */
  createAsciiBox, 
  /**
   * @function createAsciiTable
   * @description Generates an ASCII table from a 2D matrix of data.
   * @param {Array<Array<any>>} mat - The 2D matrix containing table data.
   * @param {object} options - Configuration options for the table.
   * @returns {string} The generated ASCII table string.
   */
  createAsciiTable, 
  /**
   * @function createHorizontalAsciiLine
   * @description Creates a horizontal ASCII line with optional text and styling.
   * @param {object} options - Configuration options for the line.
   * @returns {string} The generated horizontal ASCII line string.
   */
  createHorizontalAsciiLine,

  /**
   * @class ElioDB
   * @description A database abstraction layer for MySQL using mysql2, providing methods for common CRUD operations and table printing.
   */
  ElioDB,

  /**
   * @class ElioMailer
   * @description A class for sending emails using Nodemailer.
   */
  ElioMailer
}
