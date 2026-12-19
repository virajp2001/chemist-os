'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2 } from 'lucide-react';
import { formatInr } from '@/lib/utils';
import { useState } from 'react';
import type { Shift } from '@/hooks/useShift';

interface EndShiftModalProps {
  isOpen: boolean;
  shift: Pick<Shift, 'openingCash'> | null | undefined;
  onEndShift: (actualCash: number) => void;
  isLoading?: boolean;
}

export function EndShiftModal({ isOpen, shift, onEndShift, isLoading = false }: EndShiftModalProps) {
  const [actualCash, setActualCash] = useState('0');

  if (!shift) return null;

  const expectedCash = shift.openingCash || 0;
  const actual = parseFloat(actualCash) || 0;
  const difference = actual - expectedCash;

  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>🏁 End Shift</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800 space-y-2 text-sm">
            <div className="flex justify-between">
              <span>Opening Cash</span>
              <span className="font-semibold">{formatInr(expectedCash)}</span>
            </div>
            <div className="flex justify-between">
              <span>Shift Duration</span>
              <span className="font-semibold">2h 30m</span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium">Actual Cash in Drawer</label>
            <Input
              type="number"
              value={actualCash}
              onChange={(e) => setActualCash(e.target.value)}
              placeholder="₹0"
              disabled={isLoading}
            />
          </div>

          <div
            className={`p-3 rounded-lg ${difference === 0 ? 'bg-green-50 dark:bg-green-950' : difference > 0 ? 'bg-blue-50 dark:bg-blue-950' : 'bg-red-50 dark:bg-red-950'}`}
          >
            <div className="text-xs text-muted-foreground">Difference</div>
            <div
              className={`text-2xl font-bold ${difference === 0 ? 'text-green-600' : difference > 0 ? 'text-blue-600' : 'text-red-600'}`}
            >
              {difference === 0 ? '✓' : difference > 0 ? '+' : ''}
              {formatInr(Math.abs(difference))}
            </div>
          </div>

          <Button
            onClick={() => onEndShift(actual)}
            disabled={isLoading}
            className="w-full bg-orange-600 hover:bg-orange-700"
          >
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            End Shift
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
