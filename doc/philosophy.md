# Elio Framework – Philosophy
1. Core Principles

Elio Framework is designed with developer experience (DX) as the highest priority. Every design decision aims to minimize boilerplate and maximize clarity and flexibility for both frontend and backend developers.

Key Principles

Single Source of Truth

All data models are defined once (ElioModel) and shared between backend and frontend.

Schema definition drives:

Database generation (ElioDB)

API validation

Serialization / deserialization

Frontend adapters

Permissions and access control

Extensible, Chainable API

Fluent chaining is fundamental:

```javascript
api.bikes.get().with("company").filter({brand:"Trek"}).pagination(20).exec()
```

.get() / .create() / .update() / .delete() return query builders or stateful model instances, not raw responses.

Stateful Models

All API responses are hydrated into model instances automatically.

Instances carry:

_model reference

API context

Relations (lazy/fetchable)

Methods can be extended per environment:

```javascript
class Bike extends elioModels["bike"] {
  calculateGear() { ... } // frontend-only
}

class BikeBackend extends elioModels["bike"] {
  recalcMaintenanceSchedule() { ... } // backend-only
}
```

Consistency Across Frontend & Backend

Validation, field groups, and error handling are consistent.

ElioField provides agnostic validation and serialization:

email: ElioField.string().email().required()
phone: ElioField.string().optional().private()


Field groups (public, private, login, create, update) control accessibility, exposure, and validation.

2. Architectural Flow

Elio enforces a clear data flow from source of truth to UI, ensuring every layer is predictable:

Models (Single Source of Truth)
↓
Backend API (ElioApi + ElioRoute)
↓
Network Protocol (standardized JSON + serialization)
↓
Frontend Adapter (handles hydration, pagination, errors)
↓
Model Instances (stateful, chainable)
↓
Forms / UI (validated, reactive, mapped directly from models)


Every API response contains metadata: _model, data, optional pagination, and standardized error objects.

Frontend adapters automatically hydrate data into ElioModel instances with lazy-loaded relationships.

Frontend forms can bind directly to hydrated instances and fields.

3. Error Handling & Pagination
Errors

Standardized error structure:

```javascript
{
  "success": false,
  "data": null,
  "error": {
    "fields": { "email": "Invalid email" },
    "general": ["This username is already taken"]
  }
}
```

Field-level errors are bound to inputs automatically.

General errors can be displayed globally (modals, toast notifications, etc.).

Pagination

Responses include pagination metadata when requested:

```javascript
{
  "data": [...],
  "pagination": {
    "page": 1,
    "elementsPerPage": 20,
    "hasNextPage": false,
    "totalElements": 17
  }
}
```

Frontend helpers (ElioPagination) allow chainable calls:

const bikes = await api.bikes.get().pagination(20).exec()
bikes.next() // fetch next page seamlessly

4. Route Pipeline Philosophy

Every route is middleware-chain oriented:
```javascript
ElioRoute()
  .auth()             // injects user context
  .permission()       // role/group checks
  .input()            // field validation via ElioField
  .before()           // pre-processing hooks
  .handle()           // main handler
  .after()            // post-processing hooks
```

Each stage injects properties into the next stage.

Final handler outputs are automatically serialized according to _model and ElioField definitions.

5. Customization & Extensibility

Models and routes are fully extensible:

```javascript
class Bike extends elioModels["bike"] {
  calculateGear() { ... }        // frontend-only
}

ElioRoute(Bike)
  .auth()
  .handle(async ({ bike }) => {
    return bike.calculateGear()
  })
```

Developers can create environment-specific subclasses while keeping the core structure in sync via single-source-of-truth models.

6. Developer Experience Goals

Minimal boilerplate for common tasks (CRUD, validation, relations).

Chainable, readable code patterns:

await api.users.get().with("company").filter(...).pagination(20).exec()


Single file of model definitions drives:

DB schema

API endpoints

Validation

Frontend hydration

Seamless integration with frontend forms and reactive fields.

Errors, pagination, and relational data are automatically handled without repetitive code.

This philosophy file is the guiding principle for Copilot and developers alike, ensuring that all code remains consistent, predictable, and DX-friendly across the Elio ecosystem.


7. give programer full access, its cool the auto crud for the models, but there has to be an option for each model to activate the crud, by default is false, and create a ElioRouter, and let people handle the routes as they did before
# TODO
expres is
```javascript
express.get("/tasks",middleware(), (req,res)=>{


})
```

now we are
```javascript
api.post("/tasks")
  .auth()
  .input({
    email:"string" | String | ElioField.String() | Joi.String() | Zod.String(), 
    task::"string" | String | ElioField.String() | Joi.String() | Zod.String() 
    })
```




