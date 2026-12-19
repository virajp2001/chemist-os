import { withAuth } from '@/server/api';
import { getSale } from '@/server/services/sales.service';

export const GET = withAuth<{ id: string }>(({ token, params }) => getSale(token, params.id), {
  message: 'Sale loaded'
});
