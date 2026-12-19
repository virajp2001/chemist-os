import 'server-only';
import type { Session } from 'next-auth';
import { z } from 'zod';
import { auth } from '@/auth';
import { hasPermission } from '@/lib/permissions';
import type { UserRole } from '@/types/navigation';
import { BackendRequestError } from './backend';

/**
 * Response envelope used by every /api route: { success, message, data }.
 * The browser client in `lib/api-client.ts` unwraps it.
 */
export function ok<T>(data: T, message = 'OK', status = 200) {
  return Response.json({ success: true, message, data }, { status });
}

export function fail(message: string, status = 400) {
  return Response.json({ success: false, message, data: null }, { status });
}

/** Throw from a handler to return a specific status and message. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type ApiContext<P> = {
  req: Request;
  params: P;
  session: Session;
  /** Backend JWT for this user. */
  token: string;
  userId: string;
  role: UserRole;
  searchParams: URLSearchParams;
};

type HandlerOptions = {
  /** Success message in the envelope. */
  message?: string;
  /** Success status code (default 200). */
  status?: number;
  /** Permission from lib/permissions.ts required to call this route. */
  permission?: string;
};

/**
 * Wraps a route handler with authentication, permission checks and uniform error handling.
 *
 * export const GET = withAuth(async ({ token }) => listCustomers(token), { message: 'Customers loaded' });
 *
 * Return plain data (wrapped in the envelope) or a Response (sent as-is).
 */
export function withAuth<P = Record<string, never>>(
  handler: (ctx: ApiContext<P>) => Promise<unknown>,
  options: HandlerOptions = {}
) {
  return async (req: Request, routeCtx: { params: Promise<P> }): Promise<Response> => {
    try {
      const session = await auth();
      const token = session?.backendToken;
      const userId = session?.user?.id;
      if (!session?.user || !token || !userId) return fail('Unauthorized', 401);

      const role = (session.user.role ?? 'CASHIER') as UserRole;
      if (options.permission && !hasPermission(role, options.permission)) {
        return fail('You do not have permission to perform this action', 403);
      }

      const params = routeCtx?.params ? await routeCtx.params : ({} as P);
      const result = await handler({
        req,
        params,
        session,
        token,
        userId,
        role,
        searchParams: new URL(req.url).searchParams
      });

      return result instanceof Response ? result : ok(result, options.message, options.status);
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}

function toErrorResponse(error: unknown): Response {
  if (error instanceof ApiError) return fail(error.message, error.status);
  if (error instanceof BackendRequestError) return fail(error.message, error.status);
  if (error instanceof z.ZodError) {
    const first = error.issues[0];
    return fail(first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request', 400);
  }
  if (error instanceof SyntaxError) return fail('Request body must be valid JSON', 400);

  console.error('[api] unhandled error', error);
  return fail('Internal server error', 500);
}

/** Parse and validate a JSON body (throws ZodError → 400). */
export async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  return schema.parse(await req.json());
}
