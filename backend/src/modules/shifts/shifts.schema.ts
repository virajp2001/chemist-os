import { z } from 'zod';

export const startShiftSchema = z.object({
  openingCash: z.number().nonnegative('Opening cash must be non-negative')
});

export const endShiftSchema = z.object({
  actualCash: z.number().nonnegative('Actual cash must be non-negative'),
  notes: z.string().optional()
});

export type StartShiftInput = z.infer<typeof startShiftSchema>;
export type EndShiftInput = z.infer<typeof endShiftSchema>;
