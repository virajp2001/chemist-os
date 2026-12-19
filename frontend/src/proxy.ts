import { auth } from '@/auth';

export default auth((req) => {
  const { nextUrl } = req;
  const isAuthRoute = nextUrl.pathname.startsWith('/api/auth');
  const publicRoutes = new Set(['/', '/login', '/signup']);
  const isPublicRoute = publicRoutes.has(nextUrl.pathname);

  if (isAuthRoute || isPublicRoute) return;

  if (!req.auth) {
    const loginUrl = new URL('/login', nextUrl.origin);
    return Response.redirect(loginUrl);
  }
});

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)']
};
