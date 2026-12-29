import { z } from 'zod'
import User from '../models/User.js'
import Contact from '../models/Contact.js'
import Block from '../models/Block.js'
import Conversation from '../models/Conversation.js'
import UserSettings from '../models/UserSettings.js'
import { AppError } from '../utils/errors.js'

const publicFields = 'username displayName bio avatarUrl coverUrl statusText lastSeenAt createdAt'
export async function searchUsers(request, response) {
  const { q, limit } = z.object({ q: z.string().trim().min(2).max(80), limit: z.coerce.number().int().min(1).max(30).default(15) }).parse(request.query)
  const blocked = await Block.find({ $or: [{ blocker: request.user._id }, { blocked: request.user._id }] }).select('blocker blocked')
  const blockedIds = blocked.map((item) => String(item.blocker) === String(request.user._id) ? item.blocked : item.blocker)
  const users = await User.find({ _id: { $ne: request.user._id, $nin: blockedIds }, disabledAt: null, $or: [{ username: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }, { displayName: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }] }).select('username displayName avatarUrl').limit(limit)
  const ids = users.map((item) => item._id)
  const [privateProfiles, contactLinks] = await Promise.all([UserSettings.find({ user: { $in: ids }, 'privacy.profileVisibility': 'contacts' }).distinct('user'), Contact.find({ owner: request.user._id, contact: { $in: ids } }).distinct('contact')])
  const contacts = new Set(contactLinks.map(String))
  const visible = users.filter((item) => !privateProfiles.some((privateId) => String(privateId) === String(item._id)) || contacts.has(String(item._id)))
  response.json({ data: { users: visible } })
}
export async function getProfile(request, response) {
  const user = await User.findOne({ username: request.params.username.toLowerCase(), disabledAt: null }).select(publicFields)
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
  const blocked = await Block.exists({ $or: [{ blocker: request.user._id, blocked: user._id }, { blocker: user._id, blocked: request.user._id }] })
  if (blocked) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
  const [isContact, mutualGroups, settings] = await Promise.all([Contact.exists({ owner: request.user._id, contact: user._id }), Conversation.find({ kind: 'group', $and: [{ 'members.user': request.user._id }, { 'members.user': user._id }] }).select('title').limit(20), UserSettings.findOne({ user: user._id }).select('privacy.profileVisibility privacy.lastSeen')])
  if (settings?.privacy?.profileVisibility === 'contacts' && !isContact) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
  const profile = user.toObject()
  if (settings?.privacy?.lastSeen === 'nobody' || (settings?.privacy?.lastSeen === 'contacts' && !isContact)) delete profile.lastSeenAt
  response.json({ data: { user: profile, isContact: Boolean(isContact), mutualGroups } })
}
export async function updateProfile(request, response) {
  const input = z.object({ displayName: z.string().trim().min(1).max(60).optional(), username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/).transform((value) => value.toLowerCase()).optional(), bio: z.string().max(280).optional(), avatarUrl: z.string().url().max(1000).optional(), coverUrl: z.string().url().max(1000).optional(), statusText: z.string().max(80).optional() }).parse(request.body)
  if (!Object.keys(input).length) throw new AppError(400, 'EMPTY_UPDATE', 'Provide a field to update.')
  Object.assign(request.user, input); await request.user.save()
  response.json({ data: { user: request.user } })
}
export async function listContacts(request, response) {
  const links = await Contact.find({ owner: request.user._id }).sort({ createdAt: -1 }).populate('contact', publicFields)
  response.json({ data: { contacts: links.map((link) => link.contact).filter(Boolean) } })
}
export async function listBlocks(request, response) {
  const blocks = await Block.find({ blocker: request.user._id }).sort({ createdAt: -1 }).populate('blocked', publicFields)
  response.json({ data: { users: blocks.map((item) => item.blocked).filter(Boolean) } })
}
