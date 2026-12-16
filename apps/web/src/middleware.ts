import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { parseBearerToken } from '@talora/auth/src/http';
import { verifyJwt } from '@talora/auth/src/jwt';
import {
  logRequestEnd,
  logRequestStart,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from '@talora/observability';

import { safeRedirectPath } from './lib/safe-redirect';

const PUBLIC_API_ROUTES = new Set([
  '/api/v1/health',
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/verify',
  '/api/v1/auth/resend-verification',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/rep-invites/preview',
]);

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestId = resolveRequestId(request.headers);
  const startedAt = Date.now();
  const isApiRoute = pathname.startsWith('/api/v1');

  if (isApiRoute) {
    logRequestStart({
      requestId,
      method: request.method,
      path: pathname,
    });
  }

  const finalize = (response: NextResponse, userId?: string): NextResponse => {
    response.headers.set(REQUEST_ID_HEADER, requestId);
    if (isApiRoute) {
      logRequestEnd({
        requestId,
        method: request.method,
        path: pathname,
        status: response.status,
        durationMs: Math.max(0, Date.now() - startedAt),
        userId,
      });
    }
    return response;
  };

  if (isApiRoute && !PUBLIC_API_ROUTES.has(pathname)) {
    const authorization = request.headers.get('authorization');
    const isMobileClient = request.headers.get('x-talora-client') === 'mobile';
    const token =
      isMobileClient && authorization !== null
        ? parseBearerToken(authorization)
        : request.cookies.get('talora_token')?.value;

    if (!token) {
      return finalize(
        NextResponse.json(
          { code: 'UNAUTHORIZED', message: 'Authentication required', request_id: requestId },
          { status: 401 },
        ),
      );
    }

    try {
      const payload = await verifyJwt(token);

      const requestHeaders = new Headers(request.headers);
      requestHeaders.set(REQUEST_ID_HEADER, requestId);
      requestHeaders.set('x-user-id', payload.userId);
      requestHeaders.set('x-user-scope', JSON.stringify(payload));

      return finalize(
        NextResponse.next({
          request: {
            headers: requestHeaders,
          },
        }),
        payload.userId,
      );
    } catch {
      // Never log bearer or cookie credentials or token verification details.
      return finalize(
        NextResponse.json(
          { code: 'UNAUTHORIZED', message: 'Invalid or expired token', request_id: requestId },
          { status: 401 },
        ),
      );
    }
  }

  if (isApiRoute) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set(REQUEST_ID_HEADER, requestId);
    return finalize(
      NextResponse.next({
        request: {
          headers: requestHeaders,
        },
      }),
    );
  }

  // Protect dashboard routes if not logged in
  const isPublicRoute =
    ['/login', '/register', '/verify', '/forgot-password', '/reset-password', '/terms', '/privacy', '/manifest.json', '/sw.js'].includes(
      pathname,
    ) ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/invite/rep/');
  const isDashboardRoute = !isPublicRoute && !pathname.startsWith('/api/');

  if (isDashboardRoute) {
    const buildLoginRedirectUrl = () => {
      const loginUrl = new URL('/login', request.url);
      const requestedPath = safeRedirectPath(`${pathname}${request.nextUrl.search}`);
      if (requestedPath && requestedPath !== '/') {
        loginUrl.searchParams.set('next', requestedPath);
      }
      return loginUrl;
    };

    const token = request.cookies.get('talora_token')?.value;
    if (!token) {
      return finalize(NextResponse.redirect(buildLoginRedirectUrl()));
    }
    try {
      const payload = await verifyJwt(token);

      const requestHeaders = new Headers(request.headers);
      requestHeaders.set(REQUEST_ID_HEADER, requestId);
      requestHeaders.set('x-user-id', payload.userId);
      requestHeaders.set('x-user-scope', JSON.stringify(payload));

      return finalize(
        NextResponse.next({
          request: {
            headers: requestHeaders,
          },
        }),
        payload.userId,
      );
    } catch {
      const response = NextResponse.redirect(buildLoginRedirectUrl());
      response.cookies.delete('talora_token');
      return finalize(response);
    }
  }

  // If visiting /login and already logged in, redirect to dashboard or safe ?next= destination
  if (pathname === '/login') {
    const token = request.cookies.get('talora_token')?.value;
    if (token) {
      try {
        await verifyJwt(token);
        const safeNext = safeRedirectPath(request.nextUrl.searchParams.get('next'));
        return finalize(NextResponse.redirect(new URL(safeNext ?? '/', request.url)));
      } catch {
        // Invalid token, allow them to see login page
      }
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);
  return finalize(
    NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    }),
  );
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
