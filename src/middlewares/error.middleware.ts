import multer from 'multer';
import { Prisma } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { AppError, NotFoundError } from '../utils/AppError';

// Runs when no route matched the request
export function notFoundHandler(
  _req: Request,
  _res: Response,
  next: NextFunction,
): void {
  next(new NotFoundError('Route not found'));
}

function sendError(
  res: Response,
  status: number,
  message: string,
  details?: unknown,
): void {
  res.status(status).json({ error: message, ...(details ? { details } : {}) });
}

// Express recognises an error handler by its 4 parameters, so _next must stay
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  // 1. Errors we threw on purpose
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.message, err.details);
  }

  // Upload errors from Multer
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, 413, 'Image is too large (maximum 5 MB)');
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return sendError(
        res,
        400,
        'Unexpected file field: send the file in a field named "image"',
      );
    }
    return sendError(res, 400, 'Invalid upload');
  }

  // 2. Errors from Express's body parser
  const type =
    typeof err === 'object' && err !== null && 'type' in err
      ? err.type
      : undefined;
  if (type === 'entity.parse.failed') {
    return sendError(res, 400, 'Invalid JSON in request body');
  }
  if (type === 'entity.too.large') {
    return sendError(res, 413, 'Request body is too large');
  }

  // 3. Database errors we can explain safely
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return sendError(res, 409, 'A record with this value already exists');
    }
    if (err.code === 'P2025') {
      return sendError(res, 404, 'Record not found');
    }
    if (err.code === 'P2003') {
      return sendError(
        res,
        409,
        'This record is still referenced by other records',
      );
    }
  }

  // 4. Anything else is a bug: log it privately (with the request ID), tell the client nothing
  req.log.error({ err }, 'Unhandled error');
  sendError(res, 500, 'Internal server error');
}
