import multer from 'multer';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const upload = multer({
  // Keep the file in memory (a Buffer) and send it straight to Cloudinary.
  // Nothing is written to your server's disk.
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 },
});

// Expects exactly one file in the form field named "image"
export const uploadImage = upload.single('image');
