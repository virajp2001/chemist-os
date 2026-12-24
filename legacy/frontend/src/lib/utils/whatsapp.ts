import { format } from 'date-fns';

export interface WhatsAppShareData {
  billNumber: string;
  customerName?: string;
  items: Array<{
    medicineName: string;
    quantity: number;
    rate: number;
    total: number;
  }>;
  totalAmount: number;
  paymentMode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
  createdAt: string;
}

/**
 * Generate a WhatsApp message for a sale
 */
export function generateWhatsAppMessage(sale: WhatsAppShareData): string {
  const createdDate = new Date(sale.createdAt);
  const dateStr = format(createdDate, 'dd MMM yyyy');

  const paymentLabel = {
    CASH: 'Cash',
    UPI: 'UPI',
    CARD: 'Card',
    CREDIT: 'Credit'
  }[sale.paymentMode];

  let message = `🏥 *MediDukan Bill*\n`;
  message += `Bill: *${sale.billNumber}*\n`;
  message += `Date: ${dateStr}\n`;
  message += `\n`;

  message += `💊 *Items:*\n`;
  for (const item of sale.items) {
    message += `• ${item.medicineName} × ${item.quantity} = ₹${item.total.toFixed(0)}\n`;
  }

  message += `\n`;
  message += `💰 *Total: ₹${sale.totalAmount.toFixed(0)}*\n`;
  message += `✅ Payment: ${paymentLabel}\n`;

  if (sale.customerName) {
    message += `👤 Customer: ${sale.customerName}\n`;
  }

  message += `\n_Thank you for your purchase!_\n`;
  message += `_Get well soon 🙏_`;

  return message;
}

/**
 * Open WhatsApp with pre-filled message
 */
export function shareOnWhatsApp(sale: WhatsAppShareData, phoneNumber?: string): void {
  const message = generateWhatsAppMessage(sale);
  const encodedMessage = encodeURIComponent(message);

  let url: string;
  if (phoneNumber) {
    // Send to specific number
    url = `https://wa.me/${phoneNumber}?text=${encodedMessage}`;
  } else {
    // Open WhatsApp Web (user selects contact)
    url = `https://wa.me/?text=${encodedMessage}`;
  }

  window.open(url, '_blank');
}

/**
 * Copy WhatsApp message to clipboard
 */
export async function copyWhatsAppMessage(sale: WhatsAppShareData): Promise<void> {
  const message = generateWhatsAppMessage(sale);
  try {
    await navigator.clipboard.writeText(message);
  } catch (error) {
    console.error('Failed to copy to clipboard:', error);
    throw new Error('Failed to copy message to clipboard');
  }
}
