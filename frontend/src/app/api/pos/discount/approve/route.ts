import { z } from 'zod';
import { parseBody, withAuth } from '@/server/api';
import { getDiscountLimit, requiresDiscountApproval } from '@/lib/permissions';

const approveDiscountSchema = z.object({
  discountPercent: z.number().positive().max(100),
  managerPin: z.string().optional()
});

export const POST = withAuth(
  async ({ req, role }) => {
    const { discountPercent } = await parseBody(req, approveDiscountSchema);
    const maxAllowed = getDiscountLimit(role);
    return {
      allowed: discountPercent <= maxAllowed,
      maxAllowed,
      requiresApproval: requiresDiscountApproval(role, discountPercent)
    };
  },
  { message: 'Discount permission checked' }
);
