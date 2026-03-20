import Joi from 'joi'

import { Router } from "express"; 
import { passwordSchema } from '../../utils/validations.js';
import { generateRandomString, hashPassword } from '../../utils/crypto.js';
import { User } from '../../models/User.js';

import { requestTryCatch } from "../../elio-express-bundle/utils/requestTryCatch.js";
import { validateRequest } from '../../elio-express-bundle/middeware/validateRequest.js';
import { jwtVerify, PERMISSIONS, permissions } from '../../elio-express-bundle/index.js';
import { sendActivationEmail } from '../../mailer/mailer.js';

export const userSchema = Joi.object({
    token: Joi.string().length(6).pattern(/^[A-Z0-9]+$/).required(),
    email: Joi.string().email().required(),
    password: passwordSchema.required(),
    password2: Joi.string()
})

const router = Router()
export default router

// POST /auth/validate
router.post("", validateRequest(userSchema), requestTryCatch(async (req,res)=>{
  const { token, email, password } = req.value

  const {hash, salt} = hashPassword(password);

  const userData = await req.db.findOne("users",{email:email.toLowerCase(),activated:0})  

  
  const user = new User({...userData,activated:1})

  const pwdOK = user.verifyPassword(token)

  if(!pwdOK) return false


  await req.db.update("users",{activated:1,password:hash,salt},{email:email.toLowerCase(),activated:0})

  return user  
}))









router.post(
  "/resend",
  jwtVerify(), 
  permissions(PERMISSIONS.ADMIN), 
  validateRequest(Joi.object({email:Joi.string().email().required()})),
  requestTryCatch(async (req,res)=>{
    const { email } = req.value

    const user = await req.db.findOne("users",{email:email.toLowerCase(), company:req.company})
    if(!user) return res.sendBad(ERROR.INVALID_DATA, "User not found")

    if(user.activated) return res.sendBad(ERROR.INVALID_DATA, "User already activated")

    const code = generateRandomString(6)

    const success = await sendActivationEmail({
      email,
      name: user.name,
      code,
      frontendUrl: req.frontendUrl,
    })
    
    console.log(success)
    return success
})
)

