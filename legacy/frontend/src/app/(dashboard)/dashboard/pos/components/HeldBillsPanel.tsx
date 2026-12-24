'use client';

import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { formatInr } from '@/lib/utils';
import type { HeldBill } from '@/hooks/useHeldBills';

interface HeldBillsPanelProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onResume: () => void;
}

export function HeldBillsPanel({ isOpen, onOpenChange, onResume }: HeldBillsPanelProps) {
  const bills: HeldBill[] = []; // TODO: wire to useHeldBills() when this panel is used

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>⏸️ Held Bills ({bills.length})</SheetTitle>
        </SheetHeader>

        <div className="space-y-2 mt-4">
          {bills.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm">No held bills</div>
          ) : (
            bills.map((bill) => (
              <div key={bill.holdNumber} className="border rounded-lg p-3 space-y-2">
                <div className="flex justify-between">
                  <span className="font-medium">{bill.items?.length || 0} items</span>
                  <span className="font-semibold">{formatInr(bill.subtotal || 0)}</span>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      onResume();
                      onOpenChange(false);
                    }}
                    className="flex-1"
                  >
                    Resume
                  </Button>
                  <Button size="sm" variant="destructive" className="flex-1">
                    Delete
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
