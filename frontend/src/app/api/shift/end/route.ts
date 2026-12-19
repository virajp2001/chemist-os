import { parseBody, withAuth } from '@/server/api';
import { endShiftSchema } from '@/lib/validations/shift';
import { endShift } from '@/server/services/pos.service';

export const POST = withAuth(
  async ({ req, token }) => {
    const { actualCash } = await parseBody(req, endShiftSchema);
    return endShift(token, actualCash);
  },
  { message: 'Shift ended successfully', permission: 'shift.end' }
);
