import { withAuth } from '@/server/api';
import { getTopMedicines } from '@/server/services/dashboard.service';

export const GET = withAuth(({ token }) => getTopMedicines(token), { message: 'Top medicines loaded' });
