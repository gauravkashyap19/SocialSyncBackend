import { Router } from 'express'
import * as controller from '../controllers/userController.js'
import * as contacts from '../controllers/contactController.js'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/errors.js'

const router = Router()
router.use(requireAuth)
router.get('/search', asyncHandler(controller.searchUsers))
router.get('/me/contacts', asyncHandler(controller.listContacts))
router.get('/me/blocked', asyncHandler(controller.listBlocks))
router.get('/me', asyncHandler((request, response) => response.json({ data: { user: request.user } })))
router.patch('/me', asyncHandler(controller.updateProfile))
router.get('/:username', asyncHandler(controller.getProfile))
router.get('/contacts/requests', asyncHandler(contacts.listRequests))
router.post('/contacts/requests/:userId', asyncHandler(contacts.sendRequest))
router.patch('/contacts/requests/:requestId', asyncHandler(contacts.respondToRequest))
router.delete('/contacts/:userId', asyncHandler(contacts.removeContact))
router.post('/blocks/:userId', asyncHandler(contacts.blockUser))
router.delete('/blocks/:userId', asyncHandler(contacts.unblockUser))
router.post('/reports', asyncHandler(contacts.reportUser))
export default router
