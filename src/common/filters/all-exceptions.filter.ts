import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

export interface ApiEnvelope<T = unknown> {
  success: boolean;
  data: T | null;
  error: {
    code: string;
    message: string;
    details?: unknown;
  } | null;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = '内部错误';
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const raw = exception.getResponse();
      if (typeof raw === 'string') {
        message = raw;
      } else if (typeof raw === 'object' && raw !== null) {
        const r = raw as Record<string, unknown>;
        message = (r.message as string) ?? exception.message;
        code = (r.error as string) ?? code;
        details = r.details;
      }
      if (status >= 500) {
        this.logger.error(`${request.method} ${request.url} -> ${status}`, exception.stack);
      }
    } else if (exception instanceof Error) {
      this.logger.error(`${request.method} ${request.url} -> 500`, exception.stack);
      message = exception.message;
    }

    const envelope: ApiEnvelope = {
      success: false,
      data: null,
      error: { code, message, details },
    };

    response.status(status).json(envelope);
  }
}
