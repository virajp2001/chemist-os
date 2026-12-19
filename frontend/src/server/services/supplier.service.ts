import 'server-only';
import { backendRequest } from '@/server/backend';

type Supplier = {
  id: string;
  name: string;
  contact?: string;
  phone?: string;
  email?: string;
};

export async function searchSuppliers(token: string, query: string): Promise<Supplier[]> {
  const list = await backendRequest<Supplier[]>({ path: '/api/v1/suppliers', token });
  const q = query.trim().toLowerCase();
  if (!q) return list.slice(0, 20);
  return list.filter((s) => [s.name, s.contact ?? '', s.phone ?? ''].join(' ').toLowerCase().includes(q)).slice(0, 20);
}

export async function createSupplier(
  token: string,
  payload: {
    name: string;
    contact?: string;
    phone?: string;
    email?: string;
  }
) {
  return backendRequest<Supplier>({
    path: '/api/v1/suppliers',
    token,
    method: 'POST',
    body: {
      name: payload.name,
      contact: payload.contact,
      phone: payload.phone,
      email: payload.email
    }
  });
}
