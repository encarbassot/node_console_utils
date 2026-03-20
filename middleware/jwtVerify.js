import { unzipJWT } from "../utils/jwt.js";

/**
 * Express middleware to verify JWT Authorization tokens and attach user mapping to req.
 * @param {Function} tokenChecker - Optional custom function to map decoded token to db user. Automatically handles otherwise.
 * @param {Object} config - Optional config overriding JWT secrets.
 */
export default function jwtVerify(tokenChecker = null, config = {}) {
  return async (req, res, next) => {
    try {
      let token = req.body?.token || req.query?.token || req.headers["authorization"] || req.headers["Authorization"] || req.headers["authentication"] || req.headers["Authentication"];
      
      if (!token) {
        return res.status(401).json({
          success: false,
          msg: "A token is required for authentication",
        });
      }
      
      if (token.startsWith("Bearer ")) {
        token = token.replace("Bearer ", "");
      }
      
      const jwtData = unzipJWT(token, config);
      if (!jwtData) {
        return res.status(401).json({ success: false, msg: "Invalid or expired Token" });
      }

      // Check user retrieval mechanic
      let user = null;
      if (tokenChecker) {
        user = await tokenChecker(jwtData, token);
      } else {
        // Automatic DB integration built into ElioApi
        if (req.db && req.db.user) {
          // Check by standard user_id format
          if (jwtData.id) {
             user = await req.db.user.findOne({ id: jwtData.id });
          } else if (jwtData.user_id) {
             user = await req.db.user.findOne({ id: jwtData.user_id });
          }
        }
      }
  
      if (!user) {
        return res.status(401).json({ success: false, msg: "Authorized user no longer exists or invalid token payload" });
      }
  
      req.user = user;
      return next();

    } catch(err) {
      console.error("[jwtVerify Error]:", err);
      return res.status(401).json({ success: false, msg: "Invalid Token" });
    }
  }
}
