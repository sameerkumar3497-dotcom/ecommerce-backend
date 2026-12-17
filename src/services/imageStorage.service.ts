import { cloudinary, isCloudinaryConfigured } from '../config/cloudinary';
import { logger } from '../config/logger';
import { BadGatewayError } from '../utils/AppError';

const FOLDER = 'ecommerce/products';

export const imageStorage = {
  // Sends the image to Cloudinary. Cloudinary picks the file name, so users can't
  upload(buffer: Buffer): Promise<{ url: string; publicId: string }> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: FOLDER,
          resource_type: 'image',
          allowed_formats: ['jpg', 'png', 'webp'],
        },
        (error, result) => {
          if (error || !result) {
            logger.error({ err: error }, 'Cloudinary upload failed');
            return reject(
              new BadGatewayError('Image storage failed, please try again'),
            );
          }
          resolve({ url: result.secure_url, publicId: result.public_id });
        },
      );
      stream.end(buffer);
    });
  },

  // Best effort: if this fails we only have an unused file in Cloudinary, which is harmless
  async removeQuietly(publicId: string): Promise<void> {
    if (!isCloudinaryConfigured) return;
    try {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
        invalidate: true,
      });
    } catch (err) {
      logger.warn({ err, publicId }, 'Could not delete image from Cloudinary');
    }
  },
};
