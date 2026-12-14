/**
 * error.ts (middleware)
 * ---------------------------------------------------------------------------
 * Central error handler mounted last in the Express pipeline. Anything that
 * `throw`s inside a route or rejects an async handler ends up here.
 *
 *   - Zod validation errors become 400s listing the invalid fields.
 *   - Errors that carry their own 4xx status (for example malformed JSON
 *     or an oversized body from express.json) keep that status and message.
 *   - Everything else becomes a 500.
 *
 * Every error that is not a validation error is logged server-side with the
 * request method and path, in every environment: 4xx errors as a one-line
 * warning (never the request body, which may hold a password), 500s with
 * the full error and stack. In production a 500 only returns a generic
 * message, so internal details (database or AWS error text, stack traces)
 * never reach the browser.
 */

import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { env } from '../lib/env';

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Not found' });
}

function clientErrorStatus(err: unknown): number | null {
  if (typeof err !== 'object' || err === null) return null;
  const { status, statusCode } = err as { status?: unknown; statusCode?: unknown };
  const code = status ?? statusCode;
  return typeof code === 'number' && code >= 400 && code < 500 ? code : null;
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Invalid request',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  const where = `${req.method} ${req.originalUrl}`;
  const status = clientErrorStatus(err);
  if (status !== null) {
    const exposed = (err as { expose?: unknown }).expose === true && err instanceof Error;
    const message = exposed ? err.message : 'Bad request';
    console.warn(`[error] ${where} ${status}: ${message}`);
    res.status(status).json({ error: message });
    return;
  }

  console.error(`[error] ${where}`, err);

  const message =
    env.nodeEnv === 'production'
      ? 'Something went wrong. Please try again.'
      : err instanceof Error
        ? err.message
        : 'Unknown error';
  res.status(500).json({ error: message });
}
