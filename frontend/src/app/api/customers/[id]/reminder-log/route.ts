import { z } from 'zod';
import { parseBody, withAuth } from '@/server/api';
import { logCustomerReminder } from '@/server/services/customer.service';

const reminderSchema = z.object({
  mode: z.enum(['CALL', 'SMS', 'VISIT', 'WHATSAPP']).optional(),
  note: z.string().optional()
});

export const POST = withAuth<{ id: string }>(
  async ({ req, token, params }) => logCustomerReminder(token, params.id, await parseBody(req, reminderSchema)),
  { message: 'Reminder logged', status: 201 }
);
