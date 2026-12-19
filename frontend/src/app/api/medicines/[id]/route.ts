import { ApiError, parseBody, withAuth } from '@/server/api';
import { updateMedicineSchema } from '@/lib/validations/stock';
import { getMedicineById, softDeleteMedicine, updateMedicine } from '@/server/services/stock.service';

type Params = { id: string };

export const GET = withAuth<Params>(
  async ({ token, params }) => {
    const item = await getMedicineById(token, params.id);
    if (!item) throw new ApiError(404, 'Medicine not found');
    return item;
  },
  { message: 'Medicine loaded' }
);

export const PUT = withAuth<Params>(
  async ({ req, token, params }) => updateMedicine(token, params.id, await parseBody(req, updateMedicineSchema)),
  { message: 'Medicine updated', permission: 'stock.edit' }
);

export const DELETE = withAuth<Params>(({ token, params }) => softDeleteMedicine(token, params.id), {
  message: 'Medicine soft deleted',
  permission: 'stock.edit'
});
