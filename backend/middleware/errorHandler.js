/**
 * Centralized error handling middleware.
 *
 * Usage in a controller:
 *   const { AppError } = require('../middleware/errorHandler');
 *   throw new AppError('Ride not found', 404);
 *
 * Or simply throw any Error inside an async route handler wrapped with
 * `asyncHandler` (see below) and it will be caught and formatted here.
 */

/**
 * Custom error class that carries an HTTP status code.
 */
class AppError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Wraps an async route handler so any rejected promise / thrown error
 * is forwarded to next(err) instead of crashing the process or requiring
 * a try/catch in every controller.
 *
 *   router.get('/:id', asyncHandler(controller.getRide));
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

/**
 * Translates known Mongoose / JWT errors into clean, predictable
 * AppError instances so the client always gets a sensible message.
 */
const normalizeError = (err) => {
  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((e) => e.message);
    return new AppError(messages.join(', '), 400);
  }

  // Mongoose duplicate key error
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    return new AppError(`${field} already exists`, 409);
  }

  // Mongoose invalid ObjectId / cast error
  if (err.name === 'CastError') {
    return new AppError(`Invalid ${err.path}: ${err.value}`, 400);
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    return new AppError('Invalid authentication token', 401);
  }
  if (err.name === 'TokenExpiredError') {
    return new AppError('Authentication token has expired', 401);
  }

  return err;
};

/**
 * Express error-handling middleware. Must be registered LAST, after all
 * routes, with four arguments so Express recognizes it as an error handler.
 */
const errorHandler = (err, req, res, next) => {
  const normalized = normalizeError(err);
  const statusCode = normalized.statusCode || 500;
  const message = normalized.message || 'Internal server error';

  // Only log unexpected (non-operational) errors with full stack trace
  if (!normalized.isOperational) {
    console.error(`[Unhandled Error] ${req.method} ${req.originalUrl}:`, err);
  } else {
    console.error(`[${statusCode}] ${req.method} ${req.originalUrl}: ${message}`);
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV !== 'production' && !normalized.isOperational
      ? { stack: err.stack }
      : {}),
  });
};

/**
 * 404 handler for any route that didn't match. Registered after all
 * routes but before errorHandler.
 */
const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

module.exports = { AppError, asyncHandler, errorHandler, notFoundHandler };
