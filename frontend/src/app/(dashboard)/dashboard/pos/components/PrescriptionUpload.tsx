'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Upload, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

interface PrescriptionUploadProps {
  isOpen: boolean;
  requiredMedicines: string[];
  onUploadSuccess: () => void;
  onCancel: () => void;
}

export function PrescriptionUpload({ isOpen, requiredMedicines, onUploadSuccess, onCancel }: PrescriptionUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const handleFileSelect = (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must be less than 5MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => setPreview(e.target?.result as string);
    reader.readAsDataURL(file);
  };

  const handleUpload = async () => {
    if (!preview) {
      toast.error('Please select an image');
      return;
    }
    setUploading(true);
    try {
      // TODO: Upload to /api/prescription/upload
      toast.success('Prescription uploaded');
      onUploadSuccess();
    } catch {
      toast.error('Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>📷 Upload Prescription</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="rounded-lg bg-red-50 dark:bg-red-950 p-3 border border-red-200 dark:border-red-800">
            <div className="text-xs font-medium text-red-700 dark:text-red-300 mb-1">Rx Medicines Required:</div>
            <div className="text-sm text-red-600 dark:text-red-400">{requiredMedicines.join(', ')}</div>
          </div>

          {preview ? (
            <div className="relative">
              {/* Local blob preview: next/image cannot optimise object URLs. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Preview" className="w-full rounded-lg border" />
              <Button
                size="icon"
                variant="destructive"
                className="absolute top-2 right-2 h-8 w-8"
                onClick={() => setPreview(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <label className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900">
              <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
              <div className="text-sm font-medium">Drop image here or click to upload</div>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
              />
            </label>
          )}

          <div className="flex gap-2">
            <Button variant="outline" onClick={onCancel} className="flex-1">
              Cancel
            </Button>
            <Button onClick={handleUpload} disabled={!preview || uploading} className="flex-1">
              {uploading ? '⏳' : '✓'} Upload
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
