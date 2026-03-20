import Joi from 'joi'
import crypto from "node:crypto"

import { hashPassword } from "../../utils/crypto.js"
import { ElioUser } from '../../models/ElioUser.js'
import ElioError from '../../utils/ElioError.js'


export const passwordSchema = Joi.string()
  .min(4)  // Minimum length
  .regex(/[a-z]/, 'lowercase')  // At least one lowercase letter
  .messages({
    'string.min': `Password must be at least ${4} characters long`,
    'string.pattern.base': 'Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character'
  })


export const userSchema = Joi.object({
    name: Joi.string().min(4).max(50).required(),
    email: Joi.string().email().required(),
    password: passwordSchema.required(),
    password2: Joi.string(),
    phone: Joi.string().min(8).max(20).optional()
})

export default (api) => {

  const router = api.router()

  router.post("")
    .input(userSchema)
    .end(async ({ db, input, res, config, codeWaiting, api }) => {

      const { name, email, password, phone } = input

      // Check for duplicate email before doing anything else
      const existing = await db.user.findOne({ email: email.toLowerCase() })
      if (existing) {
        throw ElioError.conflict("Email already in use")
      }

      const { hash, salt } = hashPassword(password)
      const id = crypto.randomUUID()

      const validateEmail = !!config?.auth?.emailValidation

      const newUser = new ElioUser({
        id,
        name,
        email: email.toLowerCase(),
        password: hash,  // stripped from public fields by ElioUser constructor
        salt,            // stripped from public fields by ElioUser constructor
        phone,
        active: !validateEmail,
      })

      // store() is async — await it so errors surface properly
      await newUser.store(db)

      if (validateEmail) {
        const { code } = codeWaiting.push(newUser)
        const timeoutMinutes = Math.round((config?.auth?.codeExpiry ?? 20 * 60 * 1000) / 60000)

        const mailer = api?._modules?.mailer
        if (mailer) {
          try {
            await mailer.sendEmail(
              email,
              `Verifica tu cuenta — ${config?.name || 'ElioApi'}`,
              `Tu código de verificación es: ${code}. Expira en ${timeoutMinutes} minutos.`,
              `<p>Hola <strong>${name}</strong>,</p>
               <p>Tu código de verificación es: <strong>${code}</strong></p>
               <p>Expira en ${timeoutMinutes} minutos.</p>`
            )
          } catch (err) {
            console.error('[ElioApi] Failed to send verification email:', err.message)
            return res.status(500).json({ success: false, error: "Failed to send activation email" })
          }
        } else {
          console.warn(`[ElioApi] No mailer configured. Verification code for ${email}: ${code}`)
        }

        return {
          success: true,
          email,
          timeout: timeoutMinutes,
        }
      }

      // Spreading is safe: password & salt are non-enumerable on ElioUser
      return {
        success: true,
        user: { ...newUser },
      }
    })

  return router
}


// export const codeWaiting = new CodeVerificationList()

// // POST /auth/signup
// router.post("",validateRequest(userSchema), requestTryCatch(async (req,res)=>{
//   const { name, email, password, phone, location_id } = req.value
  
  
//   if(req.policies.TRUSTED_DOMAIONS_SIGNUP_POLICY){
  
//     const emailDomain = email.split("@")[1].toLowerCase()

//     const trustedDomainsRows = await req.db.find("company_configuration", {
//       field:"trusted_register_domain",
//       company: req.company,
//       enabled: true,
//     })
  
//     const trustedDomains = (trustedDomainsRows || [])
//       .map(r => (r.value || "").trim().toLowerCase())
//       .filter(Boolean);
  
//     const isAllowedDomain = trustedDomains.some(td => {
//       if (td.includes(".")) return emailDomain === td;               // domain exacto
//       return emailDomain === td || emailDomain.startsWith(td + "."); // cualquier TLD (.com, .es, etc.)
//     });
  
//     if (!isAllowedDomain) {
//       return res.sendBad(ERROR.UNAUTHORIZED, "This email domain is not allowed for registration");
//     }
    
//   }

  
//   if(location_id){
//     const location = await req.db.findOne("ubications",{id:location_id})
//     if(!location) return res.sendBad(ERROR.INVALID_DATA, "Location not found")
//   }


//   const {hash, salt} = hashPassword(password);
//   const id = crypto.randomUUID()
  
//   const notification_channel = req.policies.USER_DROPOFF_NOTIFICATION ? "email" : "none"

//   const newUser = new User({
//     id,
//     name,
//     email:email.toLowerCase(),
//     password:hash,
//     salt,
//     phone,
//     ubication_id: location_id,
//     company: req.company,
//     notification_channel,
//   })

//   req.user = newUser

//   await req.db.insert("users",{...newUser.getAllData(),company:req.company})

//   const url = req.frontendUrl
  
//   const {code} = codeWaiting.push(newUser)

//   const success = await sendActivationEmail({
//     email,
//     name,
//     code,
//     frontendUrl: url,
//     isSignup: true,
//   })

//   if(!success) return res.sendBad(ERROR.NO_EMAIL_SENT)
  
//   log(`✅ new signup for ${c("magenta",email)} (${name})`, "green")
  
//   return {
//     user: newUser,
//     email: obfuscateEmail(email),
//     timeout: EMAIL_CODE_EXPIRATION
//   }
  
  
// }))

