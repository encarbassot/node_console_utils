# elioapi

In the era we’re in—where computing is so advanced—it matters more for a language to be user-friendly than whether it is 100% optimal or only reaches 95%. We all know you’re going to ask ChatGPT to help you program X, which is why we’ve made this file [ELIOAPI_FOR_COPILOT.md](ELIOAPI_FOR_COPILOT.md). You’d better understand what GPT is telling you. And with elioapi, you can be sure you won’t compromise either efficiency or security.



A comprehensive bundle of utilities and middleware for building robust and professional APIs with Express.js. This package consolidates common functionalities like request management, JWT authentication, database interactions (MySQL), validation, email services, and console utilities into a single, easy-to-use library.

## Features

*   **Request Management**: Standardized success/error responses, custom error handling, and request body validation.
*   **JWT Authentication**: Middleware and helpers for signing, verifying, and managing JSON Web Tokens.
*   **Database (MySQL)**: An ORM-like layer for common CRUD operations, pagination, and ASCII table visualization.
*   **Validation**: Joi-based request body validation middleware.
*   **Email Services**: Integration with Nodemailer for sending emails.
*   **Security**: Password hashing and verification utilities.
*   **Console Utilities**: Advanced ASCII table and box drawing for enhanced logging.
*   **Permission Management**: Role-based permission handling.
*   **Code Verification**: Utility for managing time-sensitive verification codes.

## Installation

```bash
npm install elioapi
```

## Dependencies

This package relies on the following peer dependencies. Ensure they are installed in your project:

```bash
npm install express joi jsonwebtoken mysql2 dotenv
```

## Usage

### Getting Started

Import the necessary components from the bundle:

```javascript
import { requestManager, ElioDB, jwtVerify, validateRequest, c, createAsciiBox, ERROR } from 'elioapi';
import express from 'express';
import Joi from 'joi';
import dotenv from 'dotenv';

dotenv.config(); // Load environment variables

const app = express();
app.use(express.json()); // Enable JSON body parsing
app.use(requestManager()); // Initialize custom response methods and error handling

// Example MySQL connection
const db = new ElioDB({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

// Define a simple Joi schema for user validation
const userSchema = Joi.object({
  username: Joi.string().alphanum().min(3).max(30).required(),
  email: Joi.string().email().required(),
  password: Joi.string().pattern(new RegExp('^[a-zA-Z0-9]{3,30}$')).required(),
});

app.post('/register', validateRequest(userSchema), async (req, res) => {
  try {
    const newUser = await db.insert('users', req.body);
    res.sendOk(newUser);
  } catch (error) {
    res.catch(error, import.meta);
  }
});

app.get('/protected', jwtVerify(), (req, res) => {
  res.sendOk({ message: `Welcome, ${req.user.username}! This is a protected route.` });
});

app.listen(3000, () => {
  console.log(c('green', 'Server running on port 3000'));
  console.log(createAsciiBox('API Status', { title: 'READY', borderColor: 'green' }));
});

```



# WHY chained middleware?

