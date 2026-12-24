import { z } from 'zod';
import { UserRole } from '@prisma/client';

export const createUserSchema = z.object({
  username: z.string().min(3),
  password: z.string().min(6),
  email: z.string().email().optional(),
  role: z.nativeEnum(UserRole)
});

export const updateUserSchema = z.object({
  isActive: z.boolean().optional(),
  role: z.nativeEnum(UserRole).optional()
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
