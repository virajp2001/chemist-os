'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { formatInr } from '@/lib/utils';

interface PaymentPanelProps {
  subtotal: number;
  discountAmount?: number;
  taxAmount?: number;
  total: number;
  paymentMode: 'CASH' | 'UPI' | 'CARD' | 'UDHAAR';
  onPaymentModeChange: (mode: 'CASH' | 'UPI' | 'CARD' | 'UDHAAR') => void;
  amountPaid?: number;
  onAmountPaidChange?: (amount: number) => void;
  upiRef?: string;
  onUpiRefChange?: (ref: string) => void;
}

export function PaymentPanel({
  subtotal,
  discountAmount = 0,
  taxAmount = 0,
  total,
  paymentMode,
  onPaymentModeChange,
  amountPaid = total,
  onAmountPaidChange,
  upiRef = '',
  onUpiRefChange
}: PaymentPanelProps) {
  const change = Math.max(0, amountPaid - total);
  const upiId = 'medidukan@okhdfcbank';

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatInr(subtotal)}</span>
          </div>
          {discountAmount > 0 && (
            <div className="flex justify-between text-green-600">
              <span>Discount</span>
              <span>-{formatInr(discountAmount)}</span>
            </div>
          )}
          {taxAmount > 0 && (
            <div className="flex justify-between text-blue-600">
              <span>Tax</span>
              <span>+{formatInr(taxAmount)}</span>
            </div>
          )}
          <div className="border-t pt-2 flex justify-between font-semibold">
            <span>Total</span>
            <span>{formatInr(total)}</span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1">
          {(['CASH', 'UPI', 'CARD', 'UDHAAR'] as const).map((mode) => (
            <Button
              key={mode}
              variant={paymentMode === mode ? 'default' : 'outline'}
              size="sm"
              onClick={() => onPaymentModeChange(mode)}
              className="text-xs"
            >
              {mode === 'CASH' && '💵'}
              {mode === 'UPI' && '📱'}
              {mode === 'CARD' && '💳'}
              {mode === 'UDHAAR' && '📋'}
            </Button>
          ))}
        </div>

        {paymentMode === 'CASH' && (
          <>
            <Input
              type="number"
              placeholder="Amount"
              value={amountPaid}
              onChange={(e) => onAmountPaidChange?.(parseFloat(e.target.value) || 0)}
            />
            {change > 0 && <div className="text-sm font-semibold text-green-600">Change: {formatInr(change)}</div>}
          </>
        )}

        {paymentMode === 'UPI' && (
          <>
            <Input placeholder="UPI Reference" value={upiRef} onChange={(e) => onUpiRefChange?.(e.target.value)} />
            <div className="text-xs text-muted-foreground flex items-center gap-2">
              <code className="bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded flex-1">{upiId}</code>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                onClick={() => {
                  navigator.clipboard.writeText(upiId);
                  toast.success('Copied!');
                }}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </>
        )}

        {paymentMode === 'CARD' && <div className="text-sm text-muted-foreground">Amount: {formatInr(total)}</div>}

        {paymentMode === 'UDHAAR' && (
          <div className="text-sm text-muted-foreground">Add to customer credit account</div>
        )}
      </CardContent>
    </Card>
  );
}
