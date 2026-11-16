import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

const DEFAULT_ERROR_MESSAGE = 'Internal server error';

interface ErrorBody {
  code?: unknown;
  message?: unknown;
}

/**
 * Formats every error as
 * `{ statusCode, code, message, timestamp, path, method }`.
 * `code` is a stable machine-readable string (see docs/api-contract.md).
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const isHttpException = exception instanceof HttpException;
    const status = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const body: string | ErrorBody = isHttpException
      ? exception.getResponse()
      : DEFAULT_ERROR_MESSAGE;

    const errorResponse = {
      statusCode: status,
      code: resolveCode(body, status),
      timestamp: new Date().toISOString(),
      path: request.url,
      method: request.method,
      message: resolveMessage(body),
    };

    this.logger.error(
      `${request.method} ${request.url}`,
      isHttpException
        ? JSON.stringify(errorResponse)
        : ((exception as Error)?.stack ?? String(exception)),
      'AllExceptionsFilter',
    );

    if (response.headersSent) {
      // A streamed response (SSE) already started: the body cannot be replaced.
      response.end();
      return;
    }
    response.status(status).json(errorResponse);
  }
}

function resolveCode(body: string | ErrorBody, status: number): string {
  return typeof body === 'object' && typeof body.code === 'string'
    ? body.code
    : `http_${status}`;
}

function resolveMessage(body: string | ErrorBody): unknown {
  if (typeof body === 'string') return body;
  return body.message || DEFAULT_ERROR_MESSAGE;
}
