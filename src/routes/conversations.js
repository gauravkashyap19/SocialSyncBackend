import { Router } from 'express'
import * as conversations from '../controllers/conversationController.js'
import * as messages from '../controllers/messageController.js'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/errors.js'

const router = Router()
router.use(requireAuth)
router.get('/', asyncHandler(conversations.listConversations))
router.post('/direct/:userId', asyncHandler(conversations.createDirect))
router.post('/groups', asyncHandler(conversations.createGroup))
router.post('/channels', asyncHandler(conversations.createChannel))
router.get('/channels/discover', asyncHandler(conversations.discoverChannels))
router.post('/join/:inviteCode', asyncHandler(conversations.joinByInvite))
router.get('/search/messages', asyncHandler(messages.searchMessages))
router.get('/:conversationId/messages', asyncHandler(messages.listMessages))
router.post('/:conversationId/messages', asyncHandler(messages.createMessage))
router.post('/:conversationId/read', asyncHandler(messages.markRead))
router.get('/:conversationId/pinned', asyncHandler(messages.listPinned))
router.get('/:conversationId/media', asyncHandler(messages.sharedMedia))
router.patch('/:id', asyncHandler(conversations.updateConversation))
router.post('/:id/members', asyncHandler(conversations.addMembers))
router.delete('/:id/members/:userId', asyncHandler(conversations.removeMember))
router.patch('/:id/members/:userId/role', asyncHandler(conversations.setMemberRole))
router.delete('/:id', asyncHandler(conversations.deleteConversation))
router.post('/:id/join', asyncHandler(conversations.joinChannel))
router.get('/:id/invite', asyncHandler(conversations.getInvite))
router.patch('/:id/archive', asyncHandler(conversations.archiveConversation))
router.patch('/:id/mute', asyncHandler(conversations.muteConversation))
router.patch('/:id/pin', asyncHandler(conversations.pinConversation))
router.patch('/:id/unread', asyncHandler(conversations.markUnread))
router.delete('/:id/hide', asyncHandler(conversations.hideConversation))
router.delete('/:id/messages', asyncHandler(conversations.clearConversation))
router.patch('/messages/:messageId', asyncHandler(messages.editMessage))
router.delete('/messages/:messageId', asyncHandler(messages.deleteMessage))
router.post('/messages/:messageId/reactions', asyncHandler(messages.reactToMessage))
router.post('/messages/:messageId/pin', asyncHandler(messages.pinMessage))
router.post('/messages/:messageId/forward', asyncHandler(messages.forwardMessage))
export default router
