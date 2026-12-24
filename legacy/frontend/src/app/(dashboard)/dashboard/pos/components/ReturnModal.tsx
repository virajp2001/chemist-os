'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useState } from 'react';

type RefundMode = 'CASH' | 'UPI' | 'CARD' | 'CREDIT';

interface ReturnModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProcessReturn: (billNumber: string, data: { reason: string; refundMode: RefundMode; notes: string }) => void;
  isProcessing?: boolean;
}

export function ReturnModal({ isOpen, onClose, onProcessReturn, isProcessing = false }: ReturnModalProps) {
  const [step, setStep] = useState<'search' | 'details'>('search');
  const [billNumber, setBillNumber] = useState('');
  const [reason, setReason] = useState('WRONG_MEDICINE');
  const [refundMode, setRefundMode] = useState<RefundMode>('CASH');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  const handleSearch = () => {
    if (!billNumber.trim()) {
      setErrors(['Bill number is required']);
      return;
    }
    setStep('details');
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>↩️ Process Return</DialogTitle>
        </DialogHeader>

        {step === 'search' ? (
          <div className="space-y-4 py-4">
            <Input
              placeholder="e.g., MMS-1042"
              value={billNumber}
              onChange={(e) => {
                setBillNumber(e.target.value);
                setErrors([]);
              }}
              autoFocus
            />
            {errors.map((e, i) => (
              <div key={i} className="flex gap-2 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                {e}
              </div>
            ))}
            <Button onClick={handleSearch} className="w-full">
              Search Bill
            </Button>
          </div>
        ) : (
          <div className="space-y-4 py-4">
            <div className="text-sm font-medium">Bill: {billNumber}</div>

            <div className="space-y-2">
              <label className="block text-sm font-medium">Reason</label>
              <Select value={reason} onValueChange={setReason}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WRONG_MEDICINE">Wrong Medicine</SelectItem>
                  <SelectItem value="DAMAGED">Damaged</SelectItem>
                  <SelectItem value="EXPIRED">Expired</SelectItem>
                  <SelectItem value="OTHER">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium">Refund Mode</label>
              <Select value={refundMode} onValueChange={(v) => setRefundMode(v as RefundMode)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH">Cash</SelectItem>
                  <SelectItem value="UPI">UPI</SelectItem>
                  <SelectItem value="CARD">Card</SelectItem>
                  <SelectItem value="CREDIT">Udhaar</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium">Notes (Optional)</label>
              <Input placeholder="Additional notes..." value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>

            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setStep('search')} className="flex-1">
                Back
              </Button>
              <Button
                onClick={() => onProcessReturn(billNumber, { reason, refundMode, notes })}
                disabled={isProcessing}
                className="flex-1 bg-green-600 hover:bg-green-700"
              >
                {isProcessing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                Process
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
