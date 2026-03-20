import Joi from 'joi'

import { Router } from "express"; 
import { obfuscateEmail } from '../../utils/crypto.js';
import { User } from '../../models/User.js';
import { codeWaiting } from './signup.js';

import { ERROR } from "../../elio-express-bundle/utils/requestManager.js";
import { requestTryCatch } from "../../elio-express-bundle/utils/requestTryCatch.js";
import { validateRequest } from '../../elio-express-bundle/middeware/validateRequest.js';

export const userSchema = Joi.object({
  token: Joi.string().min(4).pattern(/^[a-zA-Z0-9]+$/).required(),
  email: Joi.string().email().required(),
  password: Joi.string().allow(''),
  password2: Joi.string().allow('')
})

const router = Router()
export default router

//     /auth/activate
router.post("",validateRequest(userSchema), requestTryCatch(async (req,res)=>{
  const { token, email } = req.value

  const userData = await req.db.findOne("users",{email:email.toLowerCase(),activated:0})  
  
  if(!userData) return res.sendBad(ERROR.UNAUTHORIZED)

  const user = new User({...userData,activated:1})

  const check = codeWaiting.check(token,user)

  if(!check) return res.sendBad(ERROR.UNAUTHORIZED)

  await req.db.update("users",{activated:1},{email:email.toLowerCase()})
  
  return {
    user: user,
    email: obfuscateEmail(email),
  }
  
}))

