import { NextResponse, type NextRequest } from 'next/server';

const PROTECTED_PREFIXES = ['/owner', '/tenant', '/admin'];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  const response = NextResponse.next();
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Note: Authoritative auth/RBAC enforcement happens strictly on the Express backend via httpOnly cookies.
  // When both web (3000) and API (4000) sit behind the same apex/origin in production,
  // ah_access_token/ah_csrf_token are readable at the edge; on separate dev ports, PortalShell validates via /auth/me.
  if (isProtected) {
    response.headers.set('Cache-Control', 'no-store');
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
