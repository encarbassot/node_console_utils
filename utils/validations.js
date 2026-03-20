import Joi from 'joi';

export const passwordSchema = Joi.string()
  .min(8)
  .pattern(new RegExp('^(?=.*[A-Z])(?=.*[0-9])'))
  .messages({
    'string.min': 'Password must be at least 8 characters long',
    'string.pattern.base': 'Password must contain at least one uppercase letter and one number'
  });
