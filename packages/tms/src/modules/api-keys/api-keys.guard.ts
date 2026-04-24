import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { ApiKeysService } from './api-keys.service';

/**
 * Guard that accepts either:
 *   - Authorization: Bearer <JWT>   (validated by existing JwtAuthGuard upstream)
 *   - X-Api-Key: <raw-key>          (validated here)
 *
 * When applied *alongside* JwtAuthGuard via `@UseGuards(JwtAuthGuard, ApiKeyOrJwtGuard)`,
 * either credential passes. This keeps controller code clean for endpoints that
 * should accept both internal ops (JWT) and 3rd-party WMS integrations (API Key).
 */
@Injectable()
export class ApiKeyOrJwtGuard implements CanActivate {
  constructor(private readonly apiKeys: ApiKeysService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: unknown }>();

    // If upstream JwtAuthGuard already populated req.user, let it through.
    if (req.user) return true;

    const raw = (req.headers['x-api-key'] as string | undefined) ?? '';
    if (!raw) {
      throw new UnauthorizedException('Missing credential (Authorization JWT or X-Api-Key)');
    }

    const key = await this.apiKeys.verify(raw);
    if (!key) {
      throw new UnauthorizedException('Invalid or expired API key');
    }

    req.user = {
      authType: 'apiKey',
      apiKeyId: key.id,
      scopes: key.scopes,
    };
    return true;
  }
}
