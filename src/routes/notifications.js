import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/errors.js'
import * as controller from '../controllers/notificationController.js'

const router = Router()
router.use(requireAuth)
router.get('/', asyncHandler(controller.listNotifications))
router.patch('/read-all', asyncHandler(controller.markAllNotifications))
router.patch('/:id/read', asyncHandler(controller.markNotification))
router.delete('/:id', asyncHandler(controller.deleteNotification))
export default router
