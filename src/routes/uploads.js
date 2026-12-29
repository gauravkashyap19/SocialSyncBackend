import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/errors.js'
import { uploadSignature } from '../controllers/uploadController.js'

const router = Router()
router.use(requireAuth)
router.post('/signature', asyncHandler(uploadSignature))
export default router
