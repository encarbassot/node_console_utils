# ElioField

//this behind the scenes
  user_id: ElioField.string().public(),

this not
const Task = new ElioModel("task", {
  title: ElioField.string().required().public(),
  description: ElioField.string().optional().public(),
  completed: ElioField.boolean().default(false).public(),
  user_id: ElioField.string().public(),
})

this
const Task = new ElioModel("task", {
  title: ElioField.string().required().public(),
  description: ElioField.string().optional().public(),
  completed: ElioField.boolean().default(false).public(),
  user: ElioField.ref(User).public(),
})



#implement ZOD & JOI apart from ElioField, and allow plain string as field

```javascript
class ElioField{
  constructor(...args){
    if (args[0] is instanceof ElioField) this = args[0]
  }

  toJoi(Joi){
    return new Joi(this)
  }

  toZod(Zod){
    return new Zod(this)
  }
}
```