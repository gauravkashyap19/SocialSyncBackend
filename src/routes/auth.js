import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import * as controller from '../controllers/authController.js'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/errors.js'

const router = Router()
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many sign-in attempts. Try again later.' } } })
router.post('/register', authLimit, asyncHandler(controller.register))
router.post('/login', authLimit, asyncHandler(controller.login))
router.post('/refresh', asyncHandler(controller.refresh))
router.post('/logout', asyncHandler(controller.logout))
router.post('/logout-all', requireAuth, asyncHandler(controller.logoutAll))
router.get('/me', requireAuth, asyncHandler(controller.me))
router.post('/verify-email', authLimit, asyncHandler(controller.verifyEmail))
router.post('/resend-verification', authLimit, asyncHandler(controller.resendVerification))
router.post('/forgot-password', authLimit, asyncHandler(controller.forgotPassword))
router.post('/reset-password', authLimit, asyncHandler(controller.resetPassword))
router.post('/change-password', requireAuth, asyncHandler(controller.changePassword))
router.delete('/account', requireAuth, asyncHandler(controller.deleteAccount))
export default router
