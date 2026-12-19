import { parseBody, withAuth } from '@/server/api';
import { startShiftSchema } from '@/lib/validations/shift';
import { startShift } from '@/server/services/pos.service';

export const POST = withAuth(
  async ({ req, token }) => {
    const { openingCash } = await parseBody(req, startShiftSchema);
    return startShift(token, openingCash);
  },
  { message: 'Shift started successfully', status: 201, permission: 'shift.start' }
);
