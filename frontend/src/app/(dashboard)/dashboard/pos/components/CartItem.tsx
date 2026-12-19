'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Trash2 } from 'lucide-react';
import { formatInr } from '@/lib/utils';

interface CartItemProps {
  medicineId: string;
  medicineName: string;
  quantity: number;
  rate: number;
  unit: 'STRIP' | 'LOOSE';
  requiresRx?: boolean;
  onQuantityChange: (qty: number) => void;
  onUnitChange: (unit: 'STRIP' | 'LOOSE') => void;
  onRemove: () => void;
}

export function CartItem({
  medicineName,
  quantity,
  rate,
  unit,
  requiresRx,
  onQuantityChange,
  onUnitChange,
  onRemove
}: CartItemProps) {
  return (
    <div className="flex items-center gap-2 p-3 border rounded-lg">
      <div className="flex-1">
        <div className="font-medium text-sm">{medicineName}</div>
        {requiresRx && <div className="text-xs text-red-600">🔴 Rx Required</div>}
      </div>

      <Input
        type="number"
        min="1"
        value={quantity}
        onChange={(e) => onQuantityChange(parseInt(e.target.value) || 1)}
        className="w-16 h-8"
      />

      <Select value={unit} onValueChange={onUnitChange}>
        <SelectTrigger className="w-24 h-8">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="STRIP">Strip</SelectItem>
          <SelectItem value="LOOSE">Loose</SelectItem>
        </SelectContent>
      </Select>

      <div className="text-sm font-semibold min-w-[60px] text-right">{formatInr(rate * quantity)}</div>

      <Button size="icon" variant="ghost" onClick={onRemove} className="h-8 w-8">
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
    </div>
  );
}
