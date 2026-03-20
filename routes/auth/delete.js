import { Router } from "express"; 
import { requestTryCatch, ERROR, jwtVerify, CodeVerificationList } from "../../elio-express-bundle/index.js";
import { obfuscateEmail } from '../../utils/crypto.js';
import { mailer_sendConfirmationDeleteAccount } from '../../mailer/mailer.js';
const EMAIL_CODE_EXPIRATION = process.env.EMAIL_CODE_EXPIRATION || 20 // Minutos


const router = Router()
export default router

const codeWaiting = new CodeVerificationList()

// POST /auth/delete
router.post("",jwtVerify(), requestTryCatch(async (req,res)=>{

  const {code} = codeWaiting.push(req.user)

  const email = req.user.with("email").email

  const success = await mailer_sendConfirmationDeleteAccount(email,{
    email_code_expiration:EMAIL_CODE_EXPIRATION,
    userName:req.user.name,
    deletion_code:code,
  })

  if(!success) return res.sendBad(ERROR.NO_EMAIL_SENT,"test")

  return{
    email: obfuscateEmail(email),
    timeout: EMAIL_CODE_EXPIRATION,
    emailSent: true
  }
  
}))


// POST /auth/delete/confirm
router.post("/confirm",jwtVerify(), requestTryCatch(async (req,res)=>{
  const {code} = req.body

  const user = codeWaiting.check(code,req.user)

  console.log(user)


  if(!user){
    return res.sendBad(ERROR.UNAUTHORIZED,"Invalid code")
  }

  const email = req.user.with("email").email

  const deleted = await req.db.delete("users",{email})
  console.log(deleted)

  return{
    message:"Account deleted"
  }
}))

