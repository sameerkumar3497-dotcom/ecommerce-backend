import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { ValidationError } from '../utils/AppError';

const keySchema = z
  .string()
  .trim()
  .min(8, { error: 'Idempotency-Key must be at least 8 characters' })
  .max(64, { error: 'Idempotency-Key must be at most 64 characters' })
  .regex(/^[A-Za-z0-9_-]+$/, {
    error:
      'Idempotency-Key may only contain letters, numbers, dashes and underscores',
  });

// Reads the optional Idempotency-Key header and keeps a clean copy in res.locals
export function readIdempotencyKey(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const header = req.get('Idempotency-Key');
  if (header === undefined) {
    return next();
  }

  const result = keySchema.safeParse(header);
  if (!result.success) {
    const message =
      result.error.issues[0]?.message ?? 'Invalid Idempotency-Key';
    return next(new ValidationError([{ field: 'Idempotency-Key', message }]));
  }

  res.locals.idempotencyKey = result.data;
  next();
}
