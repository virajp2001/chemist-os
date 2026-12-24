'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CheckCircle, Printer, MessageCircle } from 'lucide-react';
import { formatInr } from '@/lib/utils';
import { toast } from 'sonner';

interface SaleSuccessModalProps {
  isOpen: boolean;
  sale: { billNumber?: string; total: number; items?: unknown[] };
  customerName?: string;
  customerPhone?: string;
  cashierName?: string;
  onNewSale: () => void;
}

export function SaleSuccessModal({
  isOpen,
  sale,
  customerName = 'Customer',
  customerPhone = '',
  cashierName = 'Cashier',
  onNewSale
}: SaleSuccessModalProps) {
  if (!sale) return null;

  const handlePrint = () => {
    window.print();
    toast.success('Printing receipt...');
  };

  const handleShare = () => {
    if (!customerPhone) {
      toast.error('No phone number available');
      return;
    }
    const message = `Thank you for shopping at MediDukan! Bill #${sale.billNumber} Total: ${formatInr(sale.total)}`;
    const whatsappUrl = `https://wa.me/${customerPhone}?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank');
  };

  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-center">✅ Sale Completed!</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 text-center py-6">
          <CheckCircle className="h-16 w-16 text-green-600 mx-auto" />

          <div>
            <div className="text-sm text-muted-foreground">Bill #</div>
            <div className="text-2xl font-bold">{sale.billNumber}</div>
          </div>

          <div>
            <div className="text-sm text-muted-foreground">Total Amount</div>
            <div className="text-3xl font-bold text-green-600">{formatInr(sale.total)}</div>
          </div>

          <div className="space-y-1 text-sm">
            {sale.items && (
              <div>
                <span className="font-medium">{sale.items.length} items</span> sold
              </div>
            )}
            <div className="text-muted-foreground">Customer: {customerName}</div>
            <div className="text-muted-foreground">Cashier: {cashierName}</div>
          </div>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={handlePrint} className="flex-1">
            <Printer className="h-4 w-4 mr-2" />
            Print
          </Button>
          {customerPhone && (
            <Button variant="outline" onClick={handleShare} className="flex-1">
              <MessageCircle className="h-4 w-4 mr-2" />
              Share
            </Button>
          )}
        </div>

        <Button onClick={onNewSale} className="w-full bg-blue-600 hover:bg-blue-700">
          New Sale
        </Button>
      </DialogContent>
    </Dialog>
  );
}
