import Joi from 'joi'
import * as elioConsole from "../../utils/console.js";
import { scryptSync } from 'node:crypto';
import { jwtSign } from '../../utils/jwt.js';
import ElioError from '../../utils/ElioError.js';

export const userSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required(),
})



export default (api) => {
  const router = api.router()

  // POST     /auth/login
  router.post("")
    .input(userSchema)
    .end(async ({ db, input, res }) => {
      const { email, password } = input

      const userData = await db.user.findOne({ email: email.toLowerCase() })

      if (!userData) {
        elioConsole.c("red", "❌ bad login for", "magenta", email, "red", " CREDENTIALS")
        throw ElioError.unauthorized("Invalid Credentials");
      }


      const pwdEntry = await db.user_passwords.findOne({ user_id: userData.id })
      if (!pwdEntry) {
        throw ElioError.unauthorized("Invalid Credentials");
      }

      const checkHash = scryptSync(password, pwdEntry.salt, 64).toString('hex');
      if (checkHash !== pwdEntry.password) {
        throw ElioError.unauthorized("Invalid Credentials");
      }

      const refreshTimeout = 24*60*60; // 1 day in seconds
      const accessTimeout = 60*60; // 1 hour in seconds

      const refreshToken = jwtSign({ for: "REFRESH", id: userData.id }, { JWT_TIMEOUT: refreshTimeout });
      const accessToken = jwtSign({ for: "ACCESS", id: userData.id }, { JWT_TIMEOUT: accessTimeout });
      elioConsole.c("green", "✅ successful login for", "magenta", email)

      // Store refresh token in httpOnly cookie – JS can never read it
      res.cookie('refresh_token', refreshToken, {
        httpOnly: true,
        secure: false,        // set to true in production (requires HTTPS)
        sameSite: 'lax',
        maxAge: refreshTimeout * 1000,
      })

      return { 
        success: true, 
        accessToken, 
        accessTokenTimeout: accessTimeout,
        user: userData
       };
    })

  return router
}