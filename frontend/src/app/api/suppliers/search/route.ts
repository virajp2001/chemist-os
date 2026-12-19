import { withAuth } from '@/server/api';
import { searchSuppliers } from '@/server/services/supplier.service';

export const GET = withAuth(({ token, searchParams }) => searchSuppliers(token, searchParams.get('q') ?? ''), {
  message: 'Suppliers loaded'
});
