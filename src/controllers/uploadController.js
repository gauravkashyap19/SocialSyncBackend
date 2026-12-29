import { v2 as cloudinary } from 'cloudinary'
import { z } from 'zod'
import { AppError } from '../utils/errors.js'

const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'application/zip', 'audio/mpeg', 'audio/wav', 'audio/x-wav'])
export async function uploadSignature(request, response) {
  const { mimeType, size } = z.object({ mimeType: z.string().max(120), size: z.number().int().positive().max(20 * 1024 * 1024) }).parse(request.body)
  if (!allowedTypes.has(mimeType)) throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'This file type is not supported.')
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME
  const apiKey = process.env.CLOUDINARY_API_KEY
  const apiSecret = process.env.CLOUDINARY_API_SECRET
  if (!cloudName || !apiKey || !apiSecret) throw new AppError(503, 'UPLOAD_NOT_CONFIGURED', 'External media storage is not configured yet.')
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true })
  const timestamp = Math.floor(Date.now() / 1000)
  const folder = `socialsync/${request.user._id}`
  const signature = cloudinary.utils.api_sign_request({ folder, timestamp }, apiSecret)
  response.json({ data: { cloudName, apiKey, timestamp, folder, signature, uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, maxBytes: Math.min(size, 20 * 1024 * 1024) } })
}
