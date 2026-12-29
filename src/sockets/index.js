import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import Conversation from '../models/Conversation.js'
import User from '../models/User.js'
import Message from '../models/Message.js'
import Call from '../models/Call.js'
import Contact from '../models/Contact.js'
import Block from '../models/Block.js'
import UserSettings from '../models/UserSettings.js'

const onlineUsers = new Map()
const userRoom = (id) => `user:${String(id)}`
const conversationRoom = (id) => `conversation:${String(id)}`
function safeOn(socket, eventName, handler) {
  socket.on(eventName, (...args) => {
    const acknowledge = typeof args.at(-1) === 'function' ? args.at(-1) : undefined
    Promise.resolve(handler(...args)).catch((error) => {
      console.error(`Socket event ${eventName} failed:`, error.message)
      acknowledge?.({ ok: false, error: 'The real-time action could not be completed.' })
    })
  })
}

async function canSeePresence(viewerId, targetId) {
  if (viewerId === targetId) return true
  const [setting, blocked] = await Promise.all([
    UserSettings.findOne({ user: targetId }).select('privacy.onlineStatus'),
    Block.exists({ $or: [{ blocker: viewerId, blocked: targetId }, { blocker: targetId, blocked: viewerId }] }),
  ])
  if (blocked || setting?.privacy?.onlineStatus === 'nobody') return false
  if (setting?.privacy?.onlineStatus === 'contacts' && !await Contact.exists({ owner: viewerId, contact: targetId })) return false
  return true
}

async function broadcastPresence(io, targetId, online) {
  const recipients = [...onlineUsers.keys()]
  for (const viewerId of recipients) if (await canSeePresence(viewerId, targetId)) io.to(userRoom(viewerId)).emit('presence:changed', { userId: targetId, online })
}
async function sendPresenceSnapshot(socket, userId) {
  const currentOnline = [...onlineUsers.keys()].filter((id) => id !== userId)
  const visibleOnline = []
  for (const targetId of currentOnline) if (await canSeePresence(userId, targetId)) visibleOnline.push(targetId)
  socket.emit('presence:snapshot', { users: visibleOnline })
}

export function configureSocket(io) {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token
      if (!token || !process.env.JWT_ACCESS_SECRET) return next(new Error('Authentication required.'))
      const claims = jwt.verify(token, process.env.JWT_ACCESS_SECRET, { issuer: 'socialsync-api', audience: 'socialsync-client' })
      const user = await User.findById(claims.sub).select('_id disabledAt emailVerifiedAt')
      if (!user || user.disabledAt || !user.emailVerifiedAt) return next(new Error('Authentication required.'))
      socket.data.userId = String(user._id)
      next()
    } catch { next(new Error('Authentication required.')) }
  })

  io.on('connection', async (socket) => {
    const userId = socket.data.userId
    socket.join(userRoom(userId))
    const sockets = onlineUsers.get(userId) || new Set()
    const firstConnection = sockets.size === 0
    sockets.add(socket.id); onlineUsers.set(userId, sockets)
    socket.emit('server:ready', { socketId: socket.id })
    try { await sendPresenceSnapshot(socket, userId); if (firstConnection) await broadcastPresence(io, userId, true) } catch (error) { console.error('Presence initialization failed:', error.message); socket.disconnect(true); return }

    safeOn(socket, 'presence:sync', () => sendPresenceSnapshot(socket, userId))

    safeOn(socket, 'conversation:join', async (conversationId, ack = () => {}) => {
      if (!mongoose.isValidObjectId(conversationId)) return ack({ ok: false, error: 'Invalid conversation.' })
      const conversation = await Conversation.exists({ _id: conversationId, 'members.user': userId })
      if (!conversation) return ack({ ok: false, error: 'Conversation access denied.' })
      socket.join(conversationRoom(conversationId)); ack({ ok: true })
    })
    socket.on('conversation:leave', (conversationId) => socket.leave(conversationRoom(conversationId)))
    safeOn(socket, 'typing:start', async (conversationId) => {
      if (mongoose.isValidObjectId(conversationId) && await Conversation.exists({ _id: conversationId, 'members.user': userId })) socket.to(conversationRoom(conversationId)).emit('typing:changed', { conversationId, userId, typing: true })
    })
    safeOn(socket, 'typing:stop', async (conversationId) => {
      if (mongoose.isValidObjectId(conversationId) && await Conversation.exists({ _id: conversationId, 'members.user': userId })) socket.to(conversationRoom(conversationId)).emit('typing:changed', { conversationId, userId, typing: false })
    })
    safeOn(socket, 'message:delivered', async ({ messageId } = {}, ack = () => {}) => {
      if (!mongoose.isValidObjectId(messageId)) return ack({ ok: false })
      const message = await Message.findOne({ _id: messageId, receipts: { $elemMatch: { user: userId, deliveredAt: null } } })
      const receipt = message?.receipts.find((item) => String(item.user) === userId)
      if (message && receipt && !receipt.deliveredAt) { receipt.deliveredAt = new Date(); await message.save(); io.to(conversationRoom(message.conversation)).emit('message:receipt', { messageId, userId, status: 'delivered' }) }
      ack({ ok: Boolean(message) })
    })
    safeOn(socket, 'conversation:read', async ({ conversationId } = {}, ack = () => {}) => {
      if (!mongoose.isValidObjectId(conversationId)) return ack({ ok: false })
      const conversation = await Conversation.findOne({ _id: conversationId, 'members.user': userId })
      if (!conversation) return ack({ ok: false })
      const readAt = new Date()
      const settings = await UserSettings.findOne({ user: userId }).select('privacy.readReceipts')
      if (settings?.privacy?.readReceipts !== false) await Message.updateMany({ conversation: conversationId, sender: { $ne: userId }, receipts: { $elemMatch: { user: userId, readAt: null } } }, { $set: { 'receipts.$[receipt].readAt': readAt, 'receipts.$[receipt].deliveredAt': readAt } }, { arrayFilters: [{ 'receipt.user': userId, 'receipt.readAt': null }] })
      conversation.members.find((member) => String(member.user) === userId).unreadCount = 0
      conversation.members.find((member) => String(member.user) === userId).lastReadAt = readAt
      await conversation.save()
      if (settings?.privacy?.readReceipts !== false) io.to(conversationRoom(conversationId)).emit('conversation:read', { conversationId, userId, readAt })
      ack({ ok: true })
    })

    safeOn(socket, 'call:initiate', async ({ conversationId, media = 'audio' } = {}, ack = () => {}) => {
      if (!mongoose.isValidObjectId(conversationId) || !['audio', 'video'].includes(media)) return ack({ ok: false, error: 'Invalid call request.' })
      if (await Call.exists({ $or: [{ caller: userId }, { callee: userId }], status: { $in: ['ringing', 'accepted'] } })) return ack({ ok: false, error: 'You are already in a call.' })
      const conversation = await Conversation.findOne({ _id: conversationId, kind: 'direct', 'members.user': userId })
      if (!conversation || conversation.members.length !== 2) return ack({ ok: false, error: 'Calls require a private one-to-one conversation.' })
      const callee = conversation.members.find((member) => String(member.user) !== userId)?.user
      if (await Block.exists({ $or: [{ blocker: userId, blocked: callee }, { blocker: callee, blocked: userId }] })) return ack({ ok: false, error: 'Calls are unavailable for this user.' })
      const call = await Call.create({ conversation: conversation._id, caller: userId, callee, media })
      io.to(userRoom(callee)).emit('call:incoming', { callId: String(call._id), conversationId, callerId: userId, media })
      ack({ ok: true, callId: String(call._id) })
    })
    safeOn(socket, 'call:accept', async ({ callId } = {}, ack = () => {}) => {
      if (!mongoose.isValidObjectId(callId)) return ack({ ok: false })
      const call = await Call.findOneAndUpdate({ _id: callId, callee: userId, status: 'ringing' }, { $set: { status: 'accepted', answeredAt: new Date() } }, { new: true })
      if (!call) return ack({ ok: false })
      io.to(userRoom(call.caller)).emit('call:accepted', { callId, userId }); ack({ ok: true })
    })
    safeOn(socket, 'call:reject', async ({ callId } = {}, ack = () => {}) => {
      if (!mongoose.isValidObjectId(callId)) return ack({ ok: false })
      const call = await Call.findOneAndUpdate({ _id: callId, callee: userId, status: 'ringing' }, { $set: { status: 'rejected', endedAt: new Date() } }, { new: true })
      if (!call) return ack({ ok: false })
      io.to(userRoom(call.caller)).emit('call:rejected', { callId }); ack({ ok: true })
    })
    safeOn(socket, 'call:signal', async ({ callId, signalType, signal } = {}, ack = () => {}) => {
      if (!mongoose.isValidObjectId(callId) || !['offer', 'answer', 'ice'].includes(signalType)) return ack({ ok: false })
      const call = await Call.findOne({ _id: callId, status: 'accepted', $or: [{ caller: userId }, { callee: userId }] })
      if (!call) return ack({ ok: false })
      const target = String(call.caller) === userId ? call.callee : call.caller
      io.to(userRoom(target)).emit('call:signal', { callId, signalType, signal, from: userId }); ack({ ok: true })
    })
    safeOn(socket, 'call:end', async ({ callId } = {}, ack = () => {}) => {
      if (!mongoose.isValidObjectId(callId)) return ack({ ok: false })
      const call = await Call.findOne({ _id: callId, $or: [{ caller: userId }, { callee: userId }], status: { $in: ['ringing', 'accepted'] } })
      if (!call) return ack({ ok: false })
      call.status = call.answeredAt ? 'ended' : 'missed'; call.endedAt = new Date(); call.durationSeconds = call.answeredAt ? Math.max(0, Math.floor((call.endedAt - call.answeredAt) / 1000)) : 0; await call.save()
      const target = String(call.caller) === userId ? call.callee : call.caller
      io.to(userRoom(target)).emit('call:ended', { callId, status: call.status, durationSeconds: call.durationSeconds }); ack({ ok: true })
    })
    socket.on('disconnect', () => {
      const current = onlineUsers.get(userId)
      current?.delete(socket.id)
      if (!current?.size) { onlineUsers.delete(userId); User.updateOne({ _id: userId }, { $set: { lastSeenAt: new Date() } }).catch((error) => console.error('Presence update failed:', error.message)); broadcastPresence(io, userId, false).catch((error) => console.error('Presence broadcast failed:', error.message)) }
      Call.find({ $or: [{ caller: userId }, { callee: userId }], status: { $in: ['ringing', 'accepted'] } }).then(async (calls) => {
        for (const call of calls) { call.status = call.answeredAt ? 'ended' : 'missed'; call.endedAt = new Date(); call.durationSeconds = call.answeredAt ? Math.max(0, Math.floor((call.endedAt - call.answeredAt) / 1000)) : 0; await call.save(); const other = String(call.caller) === userId ? call.callee : call.caller; io.to(userRoom(other)).emit('call:ended', { callId: String(call._id), status: call.status, durationSeconds: call.durationSeconds }) }
      }).catch((error) => console.error('Call cleanup failed:', error.message))
    })
  })
}
