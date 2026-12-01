/**
 * Typed application errors. Every service throws these, and the HTTP layer maps
 * them to a stable JSON contract: { error: { code, message, details } }.
 */

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "STALE_DOSE"
  | "INVALID_STATE"
  | "RATE_LIMITED"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  STALE_DOSE: 409,
  INVALID_STATE: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

export const validationError = (message: string, details?: unknown) =>
  new AppError("VALIDATION_ERROR", message, details);

export const forbidden = (message = "You do not have access to this resource") =>
  new AppError("FORBIDDEN", message);

export const notFound = (message = "Resource not found") =>
  new AppError("NOT_FOUND", message);

export const conflict = (message: string) => new AppError("CONFLICT", message);

export const unauthenticated = (message = "Sign-in required") =>
  new AppError("UNAUTHENTICATED", message);
