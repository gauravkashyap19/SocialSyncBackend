import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import User from '../models/User.js'
import Session from '../models/Session.js'
import UserSettings from '../models/UserSettings.js'
import Contact from '../models/Contact.js'
import ContactRequest from '../models/ContactRequest.js'
import Block from '../models/Block.js'
import Conversation from '../models/Conversation.js'
import Message from '../models/Message.js'
import Notification from '../models/Notification.js'
import Community from '../models/Community.js'
import Call from '../models/Call.js'
import Report from '../models/Report.js'
import { v2 as cloudinary } from 'cloudinary'
import { issueAccessToken } from '../middleware/auth.js'
import { sendEmail } from '../services/email.js'
import { AppError } from '../utils/errors.js'

const hashToken = (value) => createHash('sha256').update(value).digest('hex')
const refreshSecret = () => {
  if (!process.env.JWT_REFRESH_SECRET || process.env.JWT_REFRESH_SECRET.length < 32) throw new AppError(503, 'AUTH_NOT_CONFIGURED', 'Authentication secrets have not been configured.')
  return process.env.JWT_REFRESH_SECRET
}
const publicUser = (user) => ({ id: String(user._id), email: user.email, username: user.username, displayName: user.displayName, bio: user.bio || '', avatarUrl: user.avatarUrl || '', createdAt: user.createdAt })
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', path: '/api/auth', maxAge: 30 * 24 * 60 * 60 * 1000 })
const emailPattern = z.string().email().max(254).transform((value) => value.toLowerCase().trim())
const registerSchema = z.object({ email: emailPattern, username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/).transform((value) => value.toLowerCase()), displayName: z.string().trim().min(1).max(60), password: z.string().min(10).max(128) })

async function deliverVerification(user) {
  const raw = randomBytes(32).toString('hex')
  user.verificationTokenHash = hashToken(raw)
  user.verificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
  await user.save()
  const link = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/#/verify-email?token=${raw}`
  await sendEmail({ to: user.email, subject: 'Verify your SocialSync email', html: `<p>Welcome to SocialSync. <a href="${link}">Verify your email address</a>.</p><p>This link expires in 24 hours.</p>` })
}

function setRefreshCookie(response, token) { response.cookie('ss_refresh', token, cookieOptions()) }
function clearRefreshCookie(response) { response.clearCookie('ss_refresh', { ...cookieOptions(), maxAge: undefined }) }
async function createSession(request, response, user) {
  const raw = randomBytes(48).toString('base64url')
  const refresh = jwt.sign({ sub: String(user._id), nonce: raw }, refreshSecret(), { expiresIn: '30d', issuer: 'socialsync-api', audience: 'socialsync-refresh' })
  await Session.create({ user: user._id, tokenHash: hashToken(refresh), expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), userAgent: request.get('user-agent')?.slice(0, 300) })
  setRefreshCookie(response, refresh)
  return issueAccessToken(user)
}

export async function register(request, response) {
  const input = registerSchema.parse(request.body)
  if (await User.exists({ $or: [{ email: input.email }, { username: input.username }] })) throw new AppError(409, 'ACCOUNT_EXISTS', 'That email or username is already registered.')
  const user = await User.create({ email: input.email, username: input.username, displayName: input.displayName, passwordHash: await bcrypt.hash(input.password, 12) })
  await UserSettings.create({ user: user._id })
  try { await deliverVerification(user) } catch (error) { console.error('Verification email failed:', error.message) }
  response.status(201).json({ data: { message: 'Account created. Check your email for a verification link.' } })
}

export async function login(request, response) {
  const input = z.object({ email: emailPattern, password: z.string().min(1).max(128) }).parse(request.body)
  const user = await User.findOne({ email: input.email }).select('+passwordHash')
  if (!user || user.disabledAt || !(await bcrypt.compare(input.password, user.passwordHash))) throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
  if (!user.emailVerifiedAt) throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email before signing in.')
  const accessToken = await createSession(request, response, user)
  response.json({ data: { accessToken, user: publicUser(user) } })
}

export async function refresh(request, response) {
  const token = request.cookies.ss_refresh
  if (!token) throw new AppError(401, 'SESSION_EXPIRED', 'Sign in to continue.')
  let claims
  try { claims = jwt.verify(token, refreshSecret(), { issuer: 'socialsync-api', audience: 'socialsync-refresh' }) } catch { clearRefreshCookie(response); throw new AppError(401, 'SESSION_EXPIRED', 'Your session has expired.') }
  const session = await Session.findOne({ user: claims.sub, tokenHash: hashToken(token), expiresAt: { $gt: new Date() } }).select('+tokenHash')
  if (!session) { clearRefreshCookie(response); throw new AppError(401, 'SESSION_EXPIRED', 'Your session has expired.') }
  const user = await User.findById(claims.sub)
  if (!user || user.disabledAt || !user.emailVerifiedAt) { await session.deleteOne(); clearRefreshCookie(response); throw new AppError(401, 'SESSION_EXPIRED', 'Your session has expired.') }
  response.json({ data: { accessToken: issueAccessToken(user), user: publicUser(user) } })
}

export async function logout(request, response) {
  if (request.cookies.ss_refresh) await Session.deleteOne({ tokenHash: hashToken(request.cookies.ss_refresh) })
  clearRefreshCookie(response)
  response.json({ data: { message: 'Signed out.' } })
}
export async function logoutAll(request, response) { await Session.deleteMany({ user: request.user._id }); clearRefreshCookie(response); response.json({ data: { message: 'All sessions signed out.' } }) }
export async function me(request, response) { response.json({ data: { user: publicUser(request.user) } }) }

export async function verifyEmail(request, response) {
  const { token } = z.object({ token: z.string().length(64).regex(/^[a-f0-9]+$/) }).parse(request.body)
  const user = await User.findOne({ verificationTokenHash: hashToken(token), verificationExpiresAt: { $gt: new Date() } }).select('+verificationTokenHash +verificationExpiresAt')
  if (!user) throw new AppError(400, 'INVALID_TOKEN', 'This verification link is invalid or expired.')
  user.emailVerifiedAt = new Date(); user.verificationTokenHash = undefined; user.verificationExpiresAt = undefined
  await user.save()
  response.json({ data: { message: 'Email verified. You can now sign in.' } })
}

export async function resendVerification(request, response) {
  const { email } = z.object({ email: emailPattern }).parse(request.body)
  const user = await User.findOne({ email, emailVerifiedAt: null })
  if (user) try { await deliverVerification(user) } catch (error) { console.error('Verification email failed:', error.message) }
  response.json({ data: { message: 'If the account needs verification, a link will be sent.' } })
}

export async function forgotPassword(request, response) {
  const { email } = z.object({ email: emailPattern }).parse(request.body)
  const user = await User.findOne({ email, disabledAt: null })
  if (user) {
    const raw = randomBytes(32).toString('hex')
    user.resetTokenHash = hashToken(raw); user.resetExpiresAt = new Date(Date.now() + 60 * 60 * 1000); await user.save()
    const link = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/#/reset-password?token=${raw}`
    try { await sendEmail({ to: user.email, subject: 'Reset your SocialSync password', html: `<p><a href="${link}">Reset your password</a>.</p><p>This link expires in one hour.</p>` }) } catch (error) { console.error('Password reset email failed:', error.message) }
  }
  response.json({ data: { message: 'If the account exists, password reset instructions will be sent.' } })
}

export async function resetPassword(request, response) {
  const { token, password } = z.object({ token: z.string().length(64).regex(/^[a-f0-9]+$/), password: z.string().min(10).max(128) }).parse(request.body)
  const user = await User.findOne({ resetTokenHash: hashToken(token), resetExpiresAt: { $gt: new Date() } }).select('+resetTokenHash +resetExpiresAt')
  if (!user) throw new AppError(400, 'INVALID_TOKEN', 'This password reset link is invalid or expired.')
  user.passwordHash = await bcrypt.hash(password, 12); user.resetTokenHash = undefined; user.resetExpiresAt = undefined; await user.save()
  await Session.deleteMany({ user: user._id })
  response.json({ data: { message: 'Password changed. Sign in with your new password.' } })
}

export async function changePassword(request, response) {
  const { currentPassword, password } = z.object({ currentPassword: z.string().min(1).max(128), password: z.string().min(10).max(128) }).parse(request.body)
  const user = await User.findById(request.user._id).select('+passwordHash')
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new AppError(400, 'PASSWORD_MISMATCH', 'Current password is incorrect.')
  user.passwordHash = await bcrypt.hash(password, 12); await user.save()
  await Session.deleteMany({ user: user._id })
  response.json({ data: { message: 'Password changed. Sign in again on your devices.' } })
}

export async function deleteAccount(request, response) {
  const { password } = z.object({ password: z.string().min(1).max(128) }).parse(request.body)
  const user = await User.findById(request.user._id).select('+passwordHash')
  if (!await bcrypt.compare(password, user.passwordHash)) throw new AppError(400, 'PASSWORD_MISMATCH', 'Password is incorrect.')
  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true })
    await Promise.all(['image', 'video', 'raw'].map((resourceType) => cloudinary.api.delete_resources_by_prefix(`socialsync/${user._id}/`, { resource_type: resourceType, invalidate: true })))
  }
  const owned = await Conversation.find({ createdBy: user._id }).select('_id kind members')
  const ownedCommunities = await Community.find({ createdBy: user._id }).select('_id members')
  const directIds = await Conversation.find({ kind: 'direct', 'members.user': user._id }).distinct('_id')
  const ownedIds = owned.filter((conversation) => conversation.kind !== 'direct').map((conversation) => conversation._id)
  await Promise.all([
    Session.deleteMany({ user: user._id }), Contact.deleteMany({ $or: [{ owner: user._id }, { contact: user._id }] }),
    ContactRequest.deleteMany({ $or: [{ from: user._id }, { to: user._id }] }), Block.deleteMany({ $or: [{ blocker: user._id }, { blocked: user._id }] }),
    Notification.deleteMany({ $or: [{ recipient: user._id }, { actor: user._id }] }), UserSettings.deleteOne({ user: user._id }),
    Call.deleteMany({ $or: [{ caller: user._id }, { callee: user._id }] }), Report.deleteMany({ reporter: user._id }),
    Message.deleteMany({ sender: user._id }), Conversation.updateMany({ 'members.user': user._id }, { $pull: { members: { user: user._id } } }),
    Community.updateMany({ 'members.user': user._id }, { $pull: { members: { user: user._id } } }),
    Message.deleteMany({ conversation: { $in: directIds } }),
  ])
  await Conversation.deleteMany({ _id: { $in: directIds } })
  await Conversation.deleteMany({ 'members.0': { $exists: false } })
  for (const conversation of owned) if (conversation.kind !== 'direct') {
    const remaining = await Conversation.findById(conversation._id)
    if (!remaining?.members.length) await Conversation.deleteOne({ _id: conversation._id })
    else { const owner = remaining.members.find((member) => member.role === 'admin') || remaining.members[0]; owner.role = 'owner'; remaining.createdBy = owner.user; await remaining.save() }
  }
  for (const community of ownedCommunities) {
    const remaining = await Community.findById(community._id)
    if (!remaining?.members.length) await Community.deleteOne({ _id: community._id })
    else { const owner = remaining.members.find((member) => member.role === 'admin') || remaining.members[0]; owner.role = 'owner'; remaining.createdBy = owner.user; await remaining.save() }
  }
  await User.deleteOne({ _id: user._id })
  clearRefreshCookie(response)
  response.json({ data: { message: 'Account deleted.' } })
}
