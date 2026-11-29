import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { ValidationError } from '../utils/AppError';

function toDetails(error: z.ZodError) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

// Validates and cleans the JSON body
export function validate(schema: z.ZodType) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body ?? {});

    if (!result.success) {
      return next(new ValidationError(toDetails(result.error)));
    }

    req.body = result.data;
    next();
  };
}

// Checks URL parameters such as /categories/:id (it does not modify them)
export function validateParams(schema: z.ZodType) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);

    if (!result.success) {
      return next(new ValidationError(toDetails(result.error)));
    }

    next();
  };
}
