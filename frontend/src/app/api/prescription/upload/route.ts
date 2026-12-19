import { ApiError, withAuth } from '@/server/api';

const MAX_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

/**
 * NOTE: file storage is not implemented yet. This validates the upload and returns
 * placeholder metadata; wire it to real storage (S3, Cloudinary, UploadThing) before production use.
 */
export const POST = withAuth(
  async ({ req }) => {
    const file = (await req.formData()).get('file');
    if (!(file instanceof File)) throw new ApiError(400, 'No file provided');
    if (!ALLOWED_TYPES.has(file.type)) throw new ApiError(400, 'Only JPG, PNG, WEBP or PDF files are allowed');
    if (file.size > MAX_SIZE_BYTES) throw new ApiError(400, 'File must be 5 MB or smaller');

    return {
      imageUrl: `/uploaded/prescription-${Date.now()}`,
      fileName: file.name,
      uploadedAt: new Date().toISOString()
    };
  },
  { message: 'Prescription uploaded successfully', status: 201, permission: 'prescription.upload' }
);
