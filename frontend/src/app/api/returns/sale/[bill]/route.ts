import { withAuth } from '@/server/api';
import { getSaleForReturn } from '@/server/services/pos.service';

export const GET = withAuth<{ bill: string }>(({ token, params }) => getSaleForReturn(token, params.bill), {
  message: 'Sale retrieved for return'
});
