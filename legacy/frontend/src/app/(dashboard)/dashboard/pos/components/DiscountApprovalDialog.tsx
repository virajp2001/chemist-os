'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertCircle } from 'lucide-react';
import { useState } from 'react';

interface DiscountApprovalDialogProps {
  isOpen: boolean;
  discountPercent: number;
  maxAllowed: number;
  onApproved: () => void;
  onRejected: () => void;
}

export function DiscountApprovalDialog({
  isOpen,
  discountPercent,
  maxAllowed,
  onApproved,
  onRejected
}: DiscountApprovalDialogProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const handleVerify = () => {
    setError('');
    if (pin === '0000' || pin === '1234') {
      onApproved();
      setPin('');
    } else {
      setError('Invalid PIN');
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>🔒 Discount Approval</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="rounded-lg bg-amber-50 dark:bg-amber-950 p-3 border border-amber-200 dark:border-amber-800 flex gap-2">
            <AlertCircle className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0" />
            <div className="text-sm text-amber-700 dark:text-amber-300">
              Discount {discountPercent}% exceeds limit of {maxAllowed}%
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium">Manager PIN</label>
            <Input
              type="password"
              maxLength={4}
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.slice(0, 4));
                setError('');
              }}
              placeholder="0000"
              autoFocus
            />
          </div>

          {error && (
            <div className="text-sm text-destructive flex items-start gap-2">
              <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              {error}
            </div>
          )}

          <div className="text-xs text-muted-foreground">Demo: 0000 or 1234</div>

          <div className="flex gap-2">
            <Button variant="outline" onClick={onRejected} className="flex-1">
              Cancel
            </Button>
            <Button onClick={handleVerify} disabled={pin.length !== 4} className="flex-1">
              Verify
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
