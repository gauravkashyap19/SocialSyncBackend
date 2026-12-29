import { Router } from 'express'
import * as controller from '../controllers/communityController.js'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/errors.js'

const router = Router()
router.use(requireAuth)
router.get('/', asyncHandler(controller.listCommunities))
router.get('/discover', asyncHandler(controller.discoverCommunities))
router.post('/', asyncHandler(controller.createCommunity))
router.patch('/:slug', asyncHandler(controller.updateCommunity))
router.post('/:slug/conversations/:conversationId', asyncHandler(controller.addCommunityConversation))
router.post('/:slug/members/:userId', asyncHandler(controller.addCommunityMember))
router.post('/join/:slug/:inviteCode', asyncHandler(controller.inviteToCommunity))
router.delete('/:slug/leave', asyncHandler(controller.leaveCommunity))
export default router
