import { z } from 'zod';
import { badRequest } from './errors';

/** Parse input with a zod schema or throw a 400 AppError with field details. */
export function validate<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    const message = first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request';
    throw badRequest(message, z.flattenError(result.error));
  }
  return result.data;
}

export const idParamSchema = z.object({ id: z.string().min(1) });

export const dateRangeQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional()
});

export const daysQuerySchema = z.object({
  days: z.coerce.number().int().positive().default(30)
});
