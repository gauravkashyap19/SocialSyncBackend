import { z } from 'zod'
import Message from '../models/Message.js'
import Conversation from '../models/Conversation.js'
import Notification from '../models/Notification.js'
import { AppError } from '../utils/errors.js'
import { assertNotBlocked, memberConversation, requireAdmin } from '../utils/access.js'
import { v2 as cloudinary } from 'cloudinary'
import UserSettings from '../models/UserSettings.js'

const id = z.string().regex(/^[a-f\d]{24}$/i)
const senderProjection = 'username displayName avatarUrl'
const attachmentSchema = z.object({ url: z.string().url().max(1000).refine((url) => process.env.CLOUDINARY_CLOUD_NAME && new URL(url).hostname === 'res.cloudinary.com' && new URL(url).pathname.startsWith(`/${process.env.CLOUDINARY_CLOUD_NAME}/`), 'Attachments must be stored in this app’s Cloudinary account.'), publicId: z.string().min(1).max(200), name: z.string().min(1).max(180), mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'application/zip', 'audio/mpeg', 'audio/wav', 'audio/x-wav']), size: z.number().int().positive().max(20 * 1024 * 1024) })
const safeMessage = (message, userId) => ({ ...message.toObject(), deliveryStatus: message.receipts?.some((receipt) => String(receipt.user) !== String(userId) && receipt.readAt) ? 'read' : message.receipts?.some((receipt) => String(receipt.user) !== String(userId) && receipt.deliveredAt) ? 'delivered' : 'sent' })

export async function listMessages(request, response) {
  const conversation = await memberConversation(request.params.conversationId, request.user._id)
  if (conversation.kind === 'direct') await assertNotBlocked(request.user._id, conversation.members.find((member) => String(member.user) !== String(request.user._id))?.user)
  const limit = z.coerce.number().int().min(1).max(100).default(40).parse(request.query.limit)
  const before = request.query.before ? new Date(z.string().datetime().parse(request.query.before)) : null
  const beforeId = request.query.beforeId ? id.parse(request.query.beforeId) : null
  if (before && Number.isNaN(before.valueOf())) throw new AppError(400, 'INVALID_CURSOR', 'Invalid message pagination cursor.')
  if (beforeId && !before) throw new AppError(400, 'INVALID_CURSOR', 'Invalid message pagination cursor.')
  const olderThan = before ? beforeId ? { $or: [{ createdAt: { $lt: before } }, { createdAt: before, _id: { $lt: beforeId } }] } : { createdAt: { $lt: before } } : {}
  const filter = { conversation: conversation._id, deletedAt: null, deletedFor: { $ne: request.user._id }, ...olderThan }
  const page = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).populate('sender', senderProjection).populate('replyTo', 'text sender createdAt').populate('replyTo.sender', senderProjection)
  const hasMore = page.length > limit; if (hasMore) page.pop()
  const messages = page.reverse()
  response.json({ data: { messages: messages.map((message) => safeMessage(message, request.user._id)), nextCursor: hasMore ? { createdAt: messages[0]?.createdAt, id: String(messages[0]?._id) } : null } })
}

export async function createMessage(request, response) {
  const conversation = await memberConversation(request.params.conversationId, request.user._id)
  if (conversation.kind === 'channel') requireAdmin(conversation, request.user._id)
  if (conversation.kind === 'direct') await assertNotBlocked(request.user._id, conversation.members.find((member) => String(member.user) !== String(request.user._id))?.user)
  const input = z.object({ text: z.string().trim().max(10000).optional().default(''), attachments: z.array(attachmentSchema).max(10).default([]), replyTo: id.optional() }).parse(request.body)
  if (!input.text && !input.attachments.length) throw new AppError(400, 'EMPTY_MESSAGE', 'Write a message or attach a file.')
  if (input.attachments.reduce((total, file) => total + file.size, 0) > 20 * 1024 * 1024) throw new AppError(413, 'UPLOAD_TOO_LARGE', 'Combined attachment size must be 20 MB or less.')
  if (input.attachments.some((file) => !file.publicId.startsWith(`socialsync/${request.user._id}/`))) throw new AppError(403, 'INVALID_UPLOAD', 'Attachments must be uploaded to your account folder first.')
  if (input.attachments.length) {
    cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true })
    await Promise.all(input.attachments.map(async (file) => {
      const resourceType = file.mimeType.startsWith('image/') ? 'image' : file.mimeType.startsWith('video/') || file.mimeType.startsWith('audio/') ? 'video' : 'raw'
      const resource = await cloudinary.api.resource(file.publicId, { resource_type: resourceType })
      if (resource.bytes > 20 * 1024 * 1024 || resource.secure_url !== file.url || !resource.public_id.startsWith(`socialsync/${request.user._id}/`)) throw new AppError(400, 'INVALID_UPLOAD', 'Uploaded file metadata did not match the stored asset.')
      file.size = resource.bytes
    }))
  }
  if (input.replyTo && !await Message.exists({ _id: input.replyTo, conversation: conversation._id, deletedAt: null })) throw new AppError(404, 'REPLY_NOT_FOUND', 'The message being replied to was not found.')
  const recipients = conversation.members.map((member) => member.user).filter((user) => String(user) !== String(request.user._id))
  const message = await Message.create({ conversation: conversation._id, sender: request.user._id, text: input.text, attachments: input.attachments, replyTo: input.replyTo, receipts: recipients.map((user) => ({ user })) })
  conversation.lastMessage = message._id
  for (const member of conversation.members) {
    member.hiddenAt = null
    if (String(member.user) !== String(request.user._id)) member.unreadCount += 1
  }
  await conversation.save()
  const io = request.app.get('io')
  const online = new Set((await io.in(recipients.map((user) => `user:${user}`)).fetchSockets()).map((socket) => String(socket.data.userId)))
  if (online.size) {
    for (const receipt of message.receipts) if (online.has(String(receipt.user))) receipt.deliveredAt = new Date()
    await message.save()
  }
  const expanded = await Message.findById(message._id).populate('sender', senderProjection).populate('replyTo', 'text sender createdAt')
  io.to(`conversation:${String(conversation._id)}`).emit('message:new', { conversationId: String(conversation._id), message: safeMessage(expanded, request.user._id) })
  for (const user of recipients) {
    const recipient = String(user)
    io.to(`user:${recipient}`).emit('conversation:changed', { conversationId: String(conversation._id), message: safeMessage(expanded, request.user._id) })
    const member = conversation.members.find((item) => String(item.user) === recipient)
    const preference = await UserSettings.findOne({ user }).select('notifications.messages notifications.groups')
    const notificationsEnabled = conversation.kind === 'direct' ? preference?.notifications?.messages !== false : preference?.notifications?.groups !== false
    if (notificationsEnabled && !(member?.mutedUntil && member.mutedUntil > new Date())) {
      await Notification.create({ recipient: user, actor: request.user._id, type: conversation.kind === 'channel' ? 'announcement' : 'message', conversation: conversation._id, message: message._id, text: input.text.slice(0, 120) })
      io.to(`user:${recipient}`).emit('notification:new', { type: conversation.kind === 'channel' ? 'announcement' : 'message', conversationId: String(conversation._id), messageId: String(message._id) })
    }
  }
  response.status(201).json({ data: { message: safeMessage(expanded, request.user._id) } })
}

async function messageForMember(messageId, userId) {
  const message = await Message.findOne({ _id: id.parse(messageId), deletedAt: null })
  if (!message) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found.')
  const conversation = await memberConversation(message.conversation, userId)
  if (conversation.kind === 'direct') await assertNotBlocked(userId, conversation.members.find((member) => String(member.user) !== String(userId))?.user)
  return message
}
export async function editMessage(request, response) {
  const { text } = z.object({ text: z.string().trim().min(1).max(10000) }).parse(request.body)
  const message = await messageForMember(request.params.messageId, request.user._id)
  if (String(message.sender) !== String(request.user._id)) throw new AppError(403, 'FORBIDDEN', 'You can only edit your own messages.')
  if (Date.now() - message.createdAt.getTime() > 15 * 60 * 1000) throw new AppError(403, 'EDIT_EXPIRED', 'Messages can only be edited for 15 minutes.')
  message.text = text; message.editedAt = new Date(); await message.save()
  request.app.get('io').to(`conversation:${String(message.conversation)}`).emit('message:updated', { conversationId: String(message.conversation), messageId: String(message._id), text, editedAt: message.editedAt })
  response.json({ data: { message } })
}
export async function deleteMessage(request, response) {
  const mode = z.enum(['me', 'everyone']).default('me').parse(request.query.for)
  const message = await messageForMember(request.params.messageId, request.user._id)
  if (mode === 'everyone') {
    if (String(message.sender) !== String(request.user._id)) throw new AppError(403, 'FORBIDDEN', 'You can only delete your own messages for everyone.')
    if (Date.now() - message.createdAt.getTime() > 60 * 60 * 1000) throw new AppError(403, 'DELETE_EXPIRED', 'Messages can only be deleted for everyone for one hour.')
    message.deletedAt = new Date(); message.text = ''; message.attachments = []; await message.save()
    request.app.get('io').to(`conversation:${String(message.conversation)}`).emit('message:deleted', { conversationId: String(message.conversation), messageId: String(message._id), mode })
  } else {
    await Message.updateOne({ _id: message._id }, { $addToSet: { deletedFor: request.user._id } })
    request.app.get('io').to(`user:${String(request.user._id)}`).emit('message:deleted', { conversationId: String(message.conversation), messageId: String(message._id), mode })
  }
  response.json({ data: { message: 'Message deleted.' } })
}
export async function reactToMessage(request, response) {
  const { emoji } = z.object({ emoji: z.string().min(1).max(16) }).parse(request.body)
  const message = await messageForMember(request.params.messageId, request.user._id)
  const existing = message.reactions.find((item) => String(item.user) === String(request.user._id))
  if (existing?.emoji === emoji) message.reactions = message.reactions.filter((item) => String(item.user) !== String(request.user._id))
  else if (existing) existing.emoji = emoji
  else message.reactions.push({ user: request.user._id, emoji })
  await message.save()
  request.app.get('io').to(`conversation:${String(message.conversation)}`).emit('message:reaction', { conversationId: String(message.conversation), messageId: String(message._id), reactions: message.reactions })
  response.json({ data: { reactions: message.reactions } })
}
export async function pinMessage(request, response) {
  const message = await messageForMember(request.params.messageId, request.user._id)
  message.pinnedAt = message.pinnedAt ? null : new Date(); await message.save()
  request.app.get('io').to(`conversation:${String(message.conversation)}`).emit('message:pinned', { conversationId: String(message.conversation), messageId: String(message._id), pinnedAt: message.pinnedAt })
  response.json({ data: { pinnedAt: message.pinnedAt } })
}
export async function forwardMessage(request, response) {
  const { conversationId } = z.object({ conversationId: id }).parse(request.body)
  const source = await messageForMember(request.params.messageId, request.user._id)
  const target = await memberConversation(conversationId, request.user._id)
  const recipients = target.members.map((item) => item.user).filter((user) => String(user) !== String(request.user._id))
  const message = await Message.create({ conversation: target._id, sender: request.user._id, text: source.text, attachments: source.attachments, forwardedFrom: source._id, receipts: recipients.map((user) => ({ user })) })
  target.lastMessage = message._id; target.members.forEach((member) => { if (String(member.user) !== String(request.user._id)) member.unreadCount++ }); await target.save()
  const expanded = await Message.findById(message._id).populate('sender', senderProjection)
  request.app.get('io').to(`conversation:${String(target._id)}`).emit('message:new', { conversationId: String(target._id), message: safeMessage(expanded, request.user._id) })
  response.status(201).json({ data: { message: safeMessage(expanded, request.user._id) } })
}
export async function markRead(request, response) {
  const conversation = await memberConversation(request.params.conversationId, request.user._id)
  const now = new Date()
  const settings = await UserSettings.findOne({ user: request.user._id }).select('privacy.readReceipts')
  if (settings?.privacy?.readReceipts !== false) await Message.updateMany({ conversation: conversation._id, sender: { $ne: request.user._id }, receipts: { $elemMatch: { user: request.user._id, readAt: null } } }, { $set: { 'receipts.$[receipt].readAt': now, 'receipts.$[receipt].deliveredAt': now } }, { arrayFilters: [{ 'receipt.user': request.user._id, 'receipt.readAt': null }] })
  const member = conversation.members.find((item) => String(item.user) === String(request.user._id)); member.unreadCount = 0; member.lastReadAt = now; await conversation.save()
  if (settings?.privacy?.readReceipts !== false) request.app.get('io').to(`conversation:${String(conversation._id)}`).emit('conversation:read', { conversationId: String(conversation._id), userId: String(request.user._id), readAt: now })
  response.json({ data: { readAt: now } })
}
export async function searchMessages(request, response) {
  const { q, conversationId, before, limit } = z.object({ q: z.string().trim().min(1).max(100), conversationId: id.optional(), before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(50).default(25) }).parse(request.query)
  const memberships = await Conversation.find({ 'members.user': request.user._id, ...(conversationId ? { _id: conversationId } : {}) }).distinct('_id')
  const filter = { conversation: { $in: memberships }, deletedAt: null, deletedFor: { $ne: request.user._id }, $text: { $search: q }, ...(before ? { createdAt: { $lt: new Date(before) } } : {}) }
  const messages = await Message.find(filter, { score: { $meta: 'textScore' } }).sort({ score: { $meta: 'textScore' }, createdAt: -1 }).limit(limit).populate('sender', senderProjection).populate('conversation', 'kind title members')
  response.json({ data: { messages: messages.map((message) => safeMessage(message, request.user._id)) } })
}
export async function listPinned(request, response) {
  const conversation = await memberConversation(request.params.conversationId, request.user._id)
  const messages = await Message.find({ conversation: conversation._id, pinnedAt: { $ne: null }, deletedAt: null, deletedFor: { $ne: request.user._id } }).sort({ pinnedAt: -1 }).limit(100).populate('sender', senderProjection)
  response.json({ data: { messages } })
}
export async function sharedMedia(request, response) {
  const conversation = await memberConversation(request.params.conversationId, request.user._id)
  const messages = await Message.find({ conversation: conversation._id, 'attachments.0': { $exists: true }, deletedAt: null, deletedFor: { $ne: request.user._id } }).sort({ createdAt: -1 }).limit(100).select('sender attachments createdAt').populate('sender', senderProjection)
  response.json({ data: { messages } })
}
