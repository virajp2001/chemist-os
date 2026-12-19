import { withAuth } from '@/server/api';
import { closeDay } from '@/server/services/pos.service';

export const POST = withAuth(({ token }) => closeDay(token), { message: 'Day closed successfully', status: 201 });
