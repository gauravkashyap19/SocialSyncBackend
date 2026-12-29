import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/errors.js'
import * as controller from '../controllers/callController.js'

const router = Router()
router.use(requireAuth)
router.get('/', asyncHandler(controller.listCalls))
router.post('/:callId/end', asyncHandler(controller.endCall))
export default router
