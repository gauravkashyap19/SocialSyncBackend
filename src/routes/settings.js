import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/errors.js'
import * as controller from '../controllers/settingsController.js'

const router = Router()
router.use(requireAuth)
router.get('/', asyncHandler(controller.getSettings))
router.patch('/', asyncHandler(controller.updateSettings))
export default router
