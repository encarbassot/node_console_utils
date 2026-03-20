
```
 TIME CONTROLL BASICS -> DISCORD
```


# API
- jwtVerify is using req.db lets make the app so authentication and DB are separated so Developers can use authentication with their own DB


# SECURE TUNNEL

``javascript
  const password = "secure"
  const email = "example@test.cat"
  const tunnel = await api.requestSecureTunnel(password)
  
  api.login(email,tunnel)
```

           CLIENT                    API
             |                        |
requestSecureTunnel()                 |
             |          ->            |
             |                 RSA & ID pair (stores private {[id]:private})
             |      <-public-         |
FORM{                                 |
  email:"",                           |
  password:{                          |
    isTunnel:true,                    |
    pub:"",                           |
    id:""                             |
  }                                   |  
}                   -FORM->           |                                     
             |                        |
             |                        |
             |                        |
             |                        |
             |                        |
             |                        |
             |                        |