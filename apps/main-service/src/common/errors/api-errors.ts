import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

/**
 * HTTP errors carrying a stable machine-readable `code` (see docs/api-contract.md).
 * `AllExceptionsFilter` copies `code` and `message` into the response body.
 */
export const notFound = (code: string, message: string) =>
  new NotFoundException({ code, message });

export const conflict = (code: string, message: string) =>
  new ConflictException({ code, message });

export const badRequest = (code: string, message: string) =>
  new BadRequestException({ code, message });
