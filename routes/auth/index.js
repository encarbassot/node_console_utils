import loginRoute from './login.js'
import signupRoute from './signup.js'
import { unzipJWT } from '../../utils/jwt.js'
import { jwtSign } from '../../utils/jwt.js'
import ElioError from '../../utils/ElioError.js'

export default (api) => {
  const router = api.router()

  // Group routes
  //     /auth
  router.use('/login', loginRoute(api))
  router.use('/signup', signupRoute(api))

  // POST /auth/refresh
  // Reads refresh token from httpOnly cookie, issues a new access token.
  // Also rotates the refresh token (new cookie is set).
  router.post('/refresh')
    .end(async ({ db, req, res }) => {
      const refreshToken = req.cookies?.refresh_token
      if (!refreshToken) throw ElioError.unauthorized('No refresh token')

      const payload = unzipJWT(refreshToken)
      if (!payload || payload.for !== 'REFRESH') {
        res.clearCookie('refresh_token')
        throw ElioError.unauthorized('Invalid or expired refresh token')
      }

      const user = await db.user.findOne({ id: payload.id })
      if (!user) {
        res.clearCookie('refresh_token')
        throw ElioError.unauthorized('User not found')
      }

      const accessTimeout  = 60 * 60        // 1 hour
      const refreshTimeout = 24 * 60 * 60  // 1 day

      const newAccessToken  = jwtSign({ for: 'ACCESS',  id: user.id }, { JWT_TIMEOUT: accessTimeout })
      const newRefreshToken = jwtSign({ for: 'REFRESH', id: user.id }, { JWT_TIMEOUT: refreshTimeout })

      // Rotate – set a fresh httpOnly cookie
      res.cookie('refresh_token', newRefreshToken, {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        maxAge: refreshTimeout * 1000,
      })

      return {
        accessToken: newAccessToken,
        accessTokenTimeout: accessTimeout,
        user,
      }
    })

  // POST /auth/logout
  // Clears the httpOnly cookie so the session is fully invalidated.
  router.post('/logout')
    .end(async ({ res }) => {
      res.clearCookie('refresh_token', { httpOnly: true, sameSite: 'lax' })
      return { success: true }
    })

  // POST /auth/activate
  // Verifies the signup code sent by email and activates the user account.
  router.post('/activate')
    .end(async ({ db, req, codeWaiting }) => {
      const { token: code, email } = req.body
      if (!code || !email) throw ElioError.badRequest('code and email are required')

      const userData = await db.user.findOne({ email: email.toLowerCase() })
      if (!userData) throw ElioError.notFound('User not found')

      // Already active — idempotent success
      if (userData.active) return { success: true }

      const found = codeWaiting.check(code, userData)
      if (!found) throw ElioError.unauthorized('Invalid or expired code')

      await db.user.update({ active: true }, { id: userData.id })

      return { success: true }
    })

  // POST /auth/validate — alias for /auth/activate (legacy route name kept for compatibility)
  router.post('/validate')
    .end(async ({ db, req, codeWaiting }) => {
      const { token: code, email } = req.body
      if (!code || !email) throw ElioError.badRequest('code and email are required')

      const userData = await db.user.findOne({ email: email.toLowerCase() })
      if (!userData) throw ElioError.notFound('User not found')

      if (userData.active) return { success: true }

      const found = codeWaiting.check(code, userData)
      if (!found) throw ElioError.unauthorized('Invalid or expired code')

      await db.user.update({ active: true }, { id: userData.id })

      return { success: true }
    })

  return router
}





