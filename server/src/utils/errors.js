export class AppError extends Error {
  constructor(statusCode, message, code = 'APP_ERROR', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message, code = 'BAD_REQUEST', details = null) {
  return new AppError(400, message, code, details);
}

export function unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED') {
  return new AppError(401, message, code);
}

export function forbidden(message = 'You do not have permission to perform this action', code = 'FORBIDDEN') {
  return new AppError(403, message, code);
}

export function notFound(message = 'Resource not found', code = 'NOT_FOUND') {
  return new AppError(404, message, code);
}

export function conflict(message = 'Resource conflict', code = 'CONFLICT') {
  return new AppError(409, message, code);
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
