import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import Conversation from '../models/Conversation.js'
import Message from '../models/Message.js'
import User from '../models/User.js'
import Contact from '../models/Contact.js'
import { AppError } from '../utils/errors.js'
import { assertNotBlocked, memberConversation, memberRole, requireAdmin } from '../utils/access.js'

const idSchema = z.string().regex(/^[a-f\d]{24}$/i)
const memberProjection = 'username displayName avatarUrl statusText'
function present(conversation, userId) {
  const membership = conversation.members.find((member) => String(member.user?._id || member.user) === String(userId))
  return { ...conversation.toObject(), myRole: membership?.role, unreadCount: membership?.unreadCount || 0, archivedAt: membership?.archivedAt || null, pinnedAt: membership?.pinnedAt || null, mutedUntil: membership?.mutedUntil || null }
}

export async function listConversations(request, response) {
  const conversations = await Conversation.find({ members: { $elemMatch: { user: request.user._id, hiddenAt: null } } }).sort({ updatedAt: -1 }).limit(100).populate('members.user', memberProjection).populate({ path: 'lastMessage', select: 'text sender createdAt attachments deletedAt deletedFor' })
  for (const conversation of conversations) {
    if (conversation.lastMessage?.deletedAt || conversation.lastMessage?.deletedFor?.some((id) => String(id) === String(request.user._id))) {
      conversation.lastMessage = await Message.findOne({ conversation: conversation._id, deletedAt: null, deletedFor: { $ne: request.user._id } }).sort({ createdAt: -1 }).select('text sender createdAt attachments deletedAt')
    }
  }
  conversations.sort((left, right) => Number(Boolean(right.members.find((member) => String(member.user?._id || member.user) === String(request.user._id))?.pinnedAt)) - Number(Boolean(left.members.find((member) => String(member.user?._id || member.user) === String(request.user._id))?.pinnedAt)) || right.updatedAt - left.updatedAt)
  response.json({ data: { conversations: conversations.map((item) => present(item, request.user._id)) } })
}
export async function createDirect(request, response) {
  const targetId = idSchema.parse(request.params.userId)
  if (String(targetId) === String(request.user._id)) throw new AppError(400, 'INVALID_RECIPIENT', 'You cannot start a conversation with yourself.')
  const target = await User.findById(targetId).select('_id disabledAt')
  if (!target || target.disabledAt) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
  await assertNotBlocked(request.user._id, targetId)
  const contacts = await Contact.exists({ owner: request.user._id, contact: targetId })
  if (!contacts) {
    const Settings = (await import('../models/UserSettings.js')).default
    const setting = await Settings.findOne({ user: targetId }).select('privacy.messagePermission')
    if (setting?.privacy?.messagePermission === 'contacts') throw new AppError(403, 'CONTACTS_ONLY', 'This user only accepts messages from contacts.')
  }
  const directKey = [String(request.user._id), String(targetId)].sort().join(':')
  let conversation = await Conversation.findOne({ directKey })
  if (!conversation) {
    try { conversation = await Conversation.create({ kind: 'direct', directKey, createdBy: request.user._id, members: [{ user: request.user._id, role: 'owner' }, { user: targetId }] }) }
    catch (error) { if (error.code !== 11000) throw error; conversation = await Conversation.findOne({ directKey }) }
  }
  await conversation.populate('members.user', memberProjection)
  response.status(201).json({ data: { conversation: present(conversation, request.user._id) } })
}
export async function createGroup(request, response) {
  const input = z.object({ title: z.string().trim().min(1).max(80), description: z.string().trim().max(500).optional().default(''), members: z.array(idSchema).max(99).default([]) }).parse(request.body)
  const ids = [...new Set([String(request.user._id), ...input.members])]
  if (ids.some((id) => id !== String(request.user._id))) {
    const users = await User.find({ _id: { $in: ids }, disabledAt: null }).select('_id')
    if (users.length !== ids.length) throw new AppError(400, 'INVALID_MEMBERS', 'One or more selected users are unavailable.')
    await Promise.all(ids.filter((id) => id !== String(request.user._id)).map((id) => assertNotBlocked(request.user._id, id)))
  }
  const conversation = await Conversation.create({ kind: 'group', title: input.title, description: input.description, createdBy: request.user._id, inviteCode: randomBytes(10).toString('hex'), members: ids.map((user, index) => ({ user, role: index === 0 ? 'owner' : 'member' })) })
  await conversation.populate('members.user', memberProjection)
  response.status(201).json({ data: { conversation: present(conversation, request.user._id) } })
}
export async function createChannel(request, response) {
  const input = z.object({ title: z.string().trim().min(1).max(80), description: z.string().trim().max(500).optional().default(''), isPublic: z.boolean().default(true) }).parse(request.body)
  const conversation = await Conversation.create({ kind: 'channel', title: input.title, description: input.description, isPublic: input.isPublic, createdBy: request.user._id, inviteCode: input.isPublic ? undefined : randomBytes(10).toString('hex'), members: [{ user: request.user._id, role: 'owner' }] })
  const inviteCode = conversation.isPublic ? null : (await Conversation.findById(conversation._id).select('+inviteCode')).inviteCode
  response.status(201).json({ data: { conversation: present(conversation, request.user._id), inviteCode } })
}
export async function discoverChannels(request, response) {
  const q = z.string().trim().max(80).optional().parse(request.query.q)
  const filter = { kind: 'channel', isPublic: true, ...(q ? { title: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } } : {}) }
  const channels = await Conversation.find(filter).sort({ updatedAt: -1 }).limit(40).select('title description imageUrl members createdAt')
  response.json({ data: { channels: channels.map((channel) => ({ _id: String(channel._id), title: channel.title, description: channel.description, imageUrl: channel.imageUrl, subscriberCount: channel.members.length, subscribed: channel.members.some((member) => String(member.user) === String(request.user._id)) })) } })
}
export async function updateConversation(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id); requireAdmin(conversation, request.user._id)
  const input = z.object({ title: z.string().trim().min(1).max(80).optional(), description: z.string().trim().max(500).optional(), imageUrl: z.string().url().max(1000).optional() }).parse(request.body)
  if (!Object.keys(input).length) throw new AppError(400, 'EMPTY_UPDATE', 'Provide a field to update.')
  Object.assign(conversation, input); await conversation.save()
  request.app.get('io').to(`conversation:${conversation.id}`).emit('conversation:updated', { conversationId: conversation.id, changes: input })
  response.json({ data: { conversation: present(conversation, request.user._id) } })
}
export async function addMembers(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id); requireAdmin(conversation, request.user._id)
  if (conversation.kind === 'direct') throw new AppError(400, 'INVALID_CONVERSATION', 'Direct conversations cannot have additional members.')
  const { members } = z.object({ members: z.array(idSchema).min(1).max(50) }).parse(request.body)
  for (const id of [...new Set(members)]) {
    if (conversation.members.some((member) => String(member.user) === id)) continue
    await assertNotBlocked(request.user._id, id)
    if (!await User.exists({ _id: id, disabledAt: null })) throw new AppError(404, 'USER_NOT_FOUND', 'A selected user was not found.')
    conversation.members.push({ user: id, role: 'member' })
    request.app.get('io').to(`user:${id}`).emit('conversation:added', { conversationId: conversation.id })
  }
  await conversation.save(); response.json({ data: { conversation: present(conversation, request.user._id) } })
}
export async function removeMember(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  const targetId = idSchema.parse(request.params.userId)
  if (String(request.user._id) !== targetId) requireAdmin(conversation, request.user._id)
  if (memberRole(conversation, targetId) === 'owner') throw new AppError(400, 'OWNER_CANNOT_LEAVE', 'Transfer ownership before leaving this conversation.')
  conversation.members = conversation.members.filter((member) => String(member.user) !== targetId)
  if (!conversation.members.length) await conversation.deleteOne(); else await conversation.save()
  request.app.get('io').to(`user:${targetId}`).emit('conversation:removed', { conversationId: String(request.params.id) })
  response.json({ data: { message: 'Member removed.' } })
}
export async function joinChannel(request, response) {
  const conversation = await Conversation.findOne({ _id: idSchema.parse(request.params.id), kind: 'channel' }).select('+inviteCode')
  if (!conversation) throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel not found.')
  if (!conversation.isPublic) {
    const code = z.string().length(20).parse(request.body.inviteCode)
    if (conversation.inviteCode !== code) throw new AppError(403, 'INVALID_INVITE', 'Invite link is invalid.')
  }
  if (!conversation.members.some((member) => String(member.user) === String(request.user._id))) conversation.members.push({ user: request.user._id })
  await conversation.save(); response.json({ data: { conversation: present(conversation, request.user._id), inviteCode: conversation.isPublic ? null : conversation.inviteCode } })
}
export async function getInvite(request, response) {
  const conversation = await Conversation.findOne({ _id: idSchema.parse(request.params.id), 'members.user': request.user._id }).select('+inviteCode')
  if (!conversation) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.')
  requireAdmin(conversation, request.user._id)
  if (!conversation.inviteCode) { conversation.inviteCode = randomBytes(10).toString('hex'); await conversation.save() }
  response.json({ data: { inviteCode: conversation.inviteCode } })
}
export async function setMemberRole(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  if (memberRole(conversation, request.user._id) !== 'owner') throw new AppError(403, 'FORBIDDEN', 'Only the owner can change administrator roles or transfer ownership.')
  const userId = idSchema.parse(request.params.userId)
  const { role } = z.object({ role: z.enum(['owner', 'admin', 'member']) }).parse(request.body)
  const target = conversation.members.find((member) => String(member.user) === userId)
  if (!target) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Conversation member not found.')
  if (String(request.user._id) === userId && role !== 'owner') throw new AppError(400, 'OWNER_TRANSFER_REQUIRED', 'Assign ownership to another member before changing your role.')
  if (role === 'owner') {
    const currentOwner = conversation.members.find((member) => member.role === 'owner')
    if (currentOwner) currentOwner.role = 'admin'
  }
  target.role = role
  await conversation.save()
  request.app.get('io').to(`conversation:${conversation.id}`).emit('conversation:updated', { conversationId: conversation.id, memberId: userId, role })
  response.json({ data: { message: 'Member role updated.' } })
}
export async function deleteConversation(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  if (conversation.kind === 'direct' || memberRole(conversation, request.user._id) !== 'owner') throw new AppError(403, 'FORBIDDEN', 'Only the owner can delete a group or channel.')
  await Promise.all([Message.deleteMany({ conversation: conversation._id }), conversation.deleteOne()])
  request.app.get('io').to(`conversation:${conversation.id}`).emit('conversation:removed', { conversationId: conversation.id })
  response.json({ data: { message: 'Conversation deleted.' } })
}
export async function joinByInvite(request, response) {
  const inviteCode = z.string().length(20).regex(/^[a-f0-9]+$/).parse(request.params.inviteCode)
  const conversation = await Conversation.findOne({ inviteCode }).select('+inviteCode')
  if (!conversation || conversation.kind === 'direct') throw new AppError(404, 'INVITE_NOT_FOUND', 'Invite link not found.')
  if (!conversation.members.some((member) => String(member.user) === String(request.user._id))) {
    await assertNotBlocked(request.user._id, conversation.createdBy)
    conversation.members.push({ user: request.user._id }); await conversation.save()
  }
  await conversation.populate('members.user', memberProjection)
  response.json({ data: { conversation: present(conversation, request.user._id) } })
}
export async function archiveConversation(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  const { archived } = z.object({ archived: z.boolean() }).parse(request.body)
  const member = conversation.members.find((item) => String(item.user) === String(request.user._id))
  member.archivedAt = archived ? new Date() : null; await conversation.save()
  response.json({ data: { archived: Boolean(member.archivedAt) } })
}
export async function muteConversation(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  const { muted } = z.object({ muted: z.boolean() }).parse(request.body)
  const member = conversation.members.find((item) => String(item.user) === String(request.user._id))
  member.mutedUntil = muted ? new Date('2099-01-01') : null; await conversation.save()
  response.json({ data: { muted: Boolean(member.mutedUntil) } })
}
export async function pinConversation(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  const { pinned } = z.object({ pinned: z.boolean() }).parse(request.body)
  const member = conversation.members.find((item) => String(item.user) === String(request.user._id))
  member.pinnedAt = pinned ? new Date() : null; await conversation.save()
  response.json({ data: { pinned: Boolean(member.pinnedAt) } })
}
export async function markUnread(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  const { unread } = z.object({ unread: z.boolean() }).parse(request.body)
  const member = conversation.members.find((item) => String(item.user) === String(request.user._id))
  member.unreadCount = unread ? Math.max(1, member.unreadCount) : 0
  if (!unread) member.lastReadAt = new Date()
  await conversation.save()
  response.json({ data: { unreadCount: member.unreadCount } })
}
export async function hideConversation(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  const member = conversation.members.find((item) => String(item.user) === String(request.user._id))
  member.hiddenAt = new Date(); await conversation.save()
  response.json({ data: { message: 'Conversation removed from your list.' } })
}
export async function clearConversation(request, response) {
  const conversation = await memberConversation(request.params.id, request.user._id)
  await Message.updateMany({ conversation: conversation._id, deletedFor: { $ne: request.user._id } }, { $addToSet: { deletedFor: request.user._id } })
  const member = conversation.members.find((item) => String(item.user) === String(request.user._id)); member.unreadCount = 0; await conversation.save()
  response.json({ data: { message: 'Conversation cleared for your account.' } })
}
