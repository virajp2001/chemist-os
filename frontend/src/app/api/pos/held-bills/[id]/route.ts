import { withAuth } from '@/server/api';
import { deleteHeldBill, resumeHeldBill } from '@/server/services/pos.service';

export const GET = withAuth<{ id: string }>(({ token, params }) => resumeHeldBill(token, params.id), {
  message: 'Held bill retrieved'
});

export const DELETE = withAuth<{ id: string }>(({ token, params }) => deleteHeldBill(token, params.id), {
  message: 'Held bill deleted'
});
