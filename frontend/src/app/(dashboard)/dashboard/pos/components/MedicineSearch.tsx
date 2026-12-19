'use client';

import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Search, Plus, Loader2 } from 'lucide-react';
import { formatInr } from '@/lib/utils';

interface Medicine {
  id: string;
  name: string;
  genericName?: string;
  stockQuantity: number;
  sellingPrice: number;
  requiresRx: boolean;
}

interface MedicineSearchProps {
  search: string;
  onSearchChange: (value: string) => void;
  medicines: Medicine[];
  isLoading: boolean;
  onAddToCart: (medicine: Medicine, unit: 'STRIP' | 'LOOSE') => void;
  todaysSalesMedicines?: Array<{ id: string; name: string }>;
}

export function MedicineSearch({ search, onSearchChange, medicines, isLoading, onAddToCart }: MedicineSearchProps) {
  const getStockColor = (stock: number) => {
    if (stock <= 0) return 'bg-red-100 text-red-700';
    if (stock < 5) return 'bg-orange-100 text-orange-700';
    if (stock <= 20) return 'bg-yellow-100 text-yellow-700';
    return 'bg-green-100 text-green-700';
  };

  return (
    <Card className="h-full">
      <CardContent className="pt-6 space-y-4">
        <div className="relative">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            autoFocus
            placeholder="Search medicines..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-10"
          />
        </div>

        <div className="space-y-2 max-h-96 overflow-y-auto">
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : medicines.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm">
              {search ? 'No medicines found' : 'Search to add medicines'}
            </div>
          ) : (
            medicines.map((med) => (
              <div key={med.id} className="border rounded-lg p-3 space-y-2">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="font-medium text-sm">{med.name}</div>
                    <div className="text-xs text-muted-foreground">{med.genericName || '—'}</div>
                  </div>
                  <Badge className={getStockColor(med.stockQuantity)}>
                    {med.stockQuantity <= 0 ? 'Out' : med.stockQuantity}
                  </Badge>
                </div>

                <div className="flex justify-between items-center">
                  <div className="text-sm">{formatInr(med.sellingPrice)}/unit</div>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      onClick={() => onAddToCart(med, 'STRIP')}
                      disabled={med.stockQuantity <= 0}
                      className="h-7 px-2 text-xs"
                    >
                      <Plus className="h-3 w-3 mr-1" /> Strip
                    </Button>
                    {med.stockQuantity > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onAddToCart(med, 'LOOSE')}
                        className="h-7 px-2 text-xs"
                      >
                        Loose
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
