import jwt from 'jsonwebtoken';
import type { UserRole } from '@prisma/client';
import { env } from '@/config/env';

export type JwtAuthPayload = {
  sub: string;
  role: UserRole;
  username: string;
};

const ROLES: readonly string[] = ['ADMIN', 'PHARMACIST', 'CASHIER'];

export function signAccessToken(payload: JwtAuthPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn']
  });
}

export function verifyAccessToken(token: string): JwtAuthPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (typeof decoded === 'string' || !decoded) {
    throw new Error('Invalid token payload');
  }

  const { sub, role, username } = decoded as jwt.JwtPayload;
  if (typeof sub !== 'string' || typeof role !== 'string' || typeof username !== 'string') {
    throw new Error('Invalid token payload');
  }
  if (!ROLES.includes(role)) {
    throw new Error('Invalid role');
  }
  return { sub, role: role as UserRole, username };
}
