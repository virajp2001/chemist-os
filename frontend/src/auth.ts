import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { z } from 'zod';
import { serverEnv } from '@/server/env';

const credentialsSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
  role: z.string().optional()
});

type BackendLoginResponse = {
  id: string;
  username: string;
  name?: string;
  email?: string | null;
  role?: string;
  accessToken: string;
};

/** Exchanges credentials for a backend JWT. Returns null on any failure (NextAuth shows "invalid login"). */
async function loginWithBackend(credentials: unknown) {
  const parsed = credentialsSchema.safeParse(credentials);
  if (!parsed.success) return null;

  try {
    const res = await fetch(new URL('/api/v1/auth/login', serverEnv.BACKEND_URL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed.data),
      cache: 'no-store'
    });
    if (!res.ok) return null;

    const data = (await res.json()) as BackendLoginResponse;
    return {
      id: data.id,
      name: data.name ?? data.username,
      email: data.email ?? null,
      role: data.role ?? 'CASHIER',
      backendToken: data.accessToken
    };
  } catch (error) {
    console.error('[auth] backend login request failed', error instanceof Error ? error.message : error);
    return null;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: 'jwt' },
  pages: { signIn: '/login' },
  providers: [
    Credentials({
      name: 'Credentials',
      credentials: {
        username: { label: 'Username', type: 'text' },
        password: { label: 'Password', type: 'password' },
        role: { label: 'Role', type: 'text' }
      },
      authorize: loginWithBackend
    })
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: string }).role ?? 'CASHIER';
        token.backendToken = (user as { backendToken?: string }).backendToken;
      }
      return token;
    },
    async session({ session, token }) {
      session.user.id = typeof token.sub === 'string' ? token.sub : '';
      session.user.role = (token.role as string) ?? 'CASHIER';
      session.backendToken = typeof token.backendToken === 'string' ? token.backendToken : undefined;
      return session;
    }
  }
});
