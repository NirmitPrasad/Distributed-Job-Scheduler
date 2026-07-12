import { Request, Response, NextFunction } from "express";
import { ZodError, ZodSchema } from "zod";
import { logger } from "./logger.js";

export interface AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;
}

export function createAppError(
  statusCode: number,
  code: string,
  message: string,
  details?: unknown
): AppError {
  const err = new Error(message) as AppError;
  err.statusCode = statusCode;
  err.code = code;
  err.details = details;
  return err;
}

export function validate(schema: ZodSchema) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        next(
          createAppError(400, "VALIDATION_ERROR", "Request validation failed", err.errors)
        );
      } else {
        next(err);
      }
    }
  };
}

export function errorHandler(
  err: Error | AppError,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  const statusCode = (err as AppError).statusCode ?? 500;
  const code = (err as AppError).code ?? "INTERNAL_ERROR";
  const requestId = req.headers["x-request-id"] ?? "unknown";

  logger.error({ err, requestId, statusCode }, "Request error");

  res.status(statusCode).json({
    error: {
      code,
      message: err.message,
      requestId,
      ...(process.env.NODE_ENV !== "production" && (err as AppError).details
        ? { details: (err as AppError).details }
        : {}),
    },
  });
}
