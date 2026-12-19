import { withAuth } from '@/server/api';
import { getAlerts } from '@/server/services/dashboard.service';

export const GET = withAuth(({ token }) => getAlerts(token), { message: 'Alerts loaded' });
