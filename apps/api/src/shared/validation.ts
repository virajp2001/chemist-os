import { z } from 'zod';
import { badRequest } from './errors.js';

/** Parse input with a zod schema, or throw a 400 VALIDATION_FAILED error naming the first bad field. */
export function validate<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    const message = first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request';
    throw badRequest(message, z.flattenError(result.error));
  }
  return result.data;
}
