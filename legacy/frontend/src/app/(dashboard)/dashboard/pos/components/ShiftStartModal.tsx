'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api-client';

interface ShiftStartModalProps {
  isOpen: boolean;
  onComplete: () => void;
}

export function ShiftStartModal({ isOpen, onComplete }: ShiftStartModalProps) {
  const [openingCash, setOpeningCash] = useState('0');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleStart = async () => {
    setError('');
    const amount = parseFloat(openingCash) || 0;

    if (amount < 0) {
      setError('Opening cash cannot be negative');
      return;
    }

    setIsLoading(true);
    try {
      await api.post('/api/shift/start', { openingCash: amount });

      toast.success('Shift started successfully');
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start shift');
      toast.error(err instanceof Error ? err.message : 'Failed to start shift');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md" onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>🏪 Start Shift</DialogTitle>
          <DialogDescription>Enter opening cash amount</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <label className="block text-sm font-medium">Opening Cash</label>
            <Input
              type="number"
              min="0"
              step="1"
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              placeholder="₹0"
              autoFocus
              disabled={isLoading}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 flex items-start gap-2">
              <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
              <span className="text-sm text-destructive">{error}</span>
            </div>
          )}

          <Button
            onClick={handleStart}
            disabled={isLoading}
            className="w-full bg-green-600 hover:bg-green-700"
            size="lg"
          >
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Start Shift
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
