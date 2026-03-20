import Joi from 'joi'

import { Router } from "express"; 

import { jwtVerify } from '../../elio-express-bundle/utils/jwt.js';
import { validateRequest } from '../../elio-express-bundle/middeware/validateRequest.js';
import CodeVerificationList from '../../elio-express-bundle/utils/CodeVerificationList.js';
import { requestTryCatch } from "../../elio-express-bundle/utils/requestTryCatch.js";
import { ERROR } from "../../elio-express-bundle/utils/requestManager.js";

import { passwordSchema } from '../../utils/validations.js';
import { hashPassword, obfuscateEmail } from '../../utils/crypto.js';
import { User } from '../../models/User.js';

import { mailer_sendConfirmationChangePassword } from '../../mailer/mailer.js';
const EMAIL_CODE_EXPIRATION = process.env.EMAIL_CODE_EXPIRATION || 20 // Minutos



const changePasswordSchema = Joi.object({
    oldPassword: Joi.string().required(),
    password: passwordSchema.required(),
    password2: Joi.string()
})


const router = Router()
export default router

// POST /auth/password/change
router.post("/change", jwtVerify(), validateRequest(changePasswordSchema), requestTryCatch(async (req,res)=>{
  const {oldPassword,password} = req.value
  const user = req.user.getAllData()

  console.log("PASSWORD CHANGE",user)
  
  const pwdOK = req.user.verifyPassword(oldPassword)
  if(!pwdOK) return res.sendBad(ERROR.CREDENTIALS)
  
  const {hash, salt} = hashPassword(password);

  const update = await req.db.update("users",{password:hash,salt},{id:user.id,activated:1})

  console.log(update)

  return true


}))








const codeWaiting = new CodeVerificationList()






const requestResetPasswordSchema = Joi.object({
    email: Joi.string().email().required()
})

// POST /auth/password/request-reset
router.post("/request-reset", validateRequest(requestResetPasswordSchema), requestTryCatch(async (req,res)=>{
  const {email} = req.value

  const userData = await req.db.findOne("users",{email})

  if(!userData) return res.sendBad(ERROR.NOT_FOUND,{fields:{email:"Email not found"}})

  const user = new User(userData)

  const {code} = codeWaiting.push(user)

  const success = await mailer_sendConfirmationChangePassword(email,{
    email_code_expiration:EMAIL_CODE_EXPIRATION,
    userName:user.name,
    reset_code:code,
  })

  if(!success) return res.sendBad(ERROR.NO_EMAIL_SENT)

  // const {code} = codeWaiting.push(email)
  // console.log("REQUEST RESET",email)

  return {
    email: obfuscateEmail(email),
    timeout: EMAIL_CODE_EXPIRATION,
  }
  
}))


// POST /auth/password/reset
const resetPasswordSchema = Joi.object({
    password:Joi.string().required(),
    password2:Joi.string().optional(),
    code: Joi.string().required(),
    email: Joi.string().email().required(),
})


router.post("/reset", validateRequest(resetPasswordSchema), requestTryCatch(async (req,res)=>{
  const {password,code,email} = req.value

  const userData = await req.db.findOne("users",{email})
  if(!userData) return res.sendBad(ERROR.NOT_FOUND,{fields:{email:"Email not found"}})
  const realUser = new User(userData)


  const {data:user} = codeWaiting.check(code,realUser)

  if(!user)  return res.sendBad(ERROR.UNAUTHORIZED,{fields:{code:"Invalid code"}})

  const {hash, salt} = hashPassword(password);

  console.log("RESET PASSWORD",user, userData)

  const update = await req.db.update("users",{password:hash,salt,activated:1},{id:userData.id})

  console.log(update)

  return true
}))