import { z } from 'zod'
import ContactRequest from '../models/ContactRequest.js'
import Contact from '../models/Contact.js'
import Block from '../models/Block.js'
import Notification from '../models/Notification.js'
import User from '../models/User.js'
import { AppError } from '../utils/errors.js'
import { assertNotBlocked } from '../utils/access.js'

const id = z.string().regex(/^[a-f\d]{24}$/i)
const projection = 'username displayName avatarUrl'
export async function sendRequest(request, response) {
  const to = id.parse(request.params.userId)
  if (String(to) === String(request.user._id)) throw new AppError(400, 'INVALID_RECIPIENT', 'You cannot add yourself.')
  if (!await User.exists({ _id: to, disabledAt: null })) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
  await assertNotBlocked(request.user._id, to)
  if (await Contact.exists({ owner: request.user._id, contact: to })) throw new AppError(409, 'ALREADY_CONTACT', 'This person is already a contact.')
  const reverse = await ContactRequest.findOne({ from: to, to: request.user._id, status: 'pending' })
  if (reverse) return acceptRequestById(request, response, reverse)
  let contactRequest = await ContactRequest.findOne({ from: request.user._id, to })
  if (contactRequest?.status === 'pending') throw new AppError(409, 'REQUEST_PENDING', 'A request is already pending.')
  if (contactRequest) { contactRequest.status = 'pending'; await contactRequest.save() }
  else contactRequest = await ContactRequest.create({ from: request.user._id, to })
  await Notification.create({ recipient: to, actor: request.user._id, type: 'contact_request', text: 'sent you a contact request' })
  request.app.get('io').to(`user:${String(to)}`).emit('contact:request', { requestId: String(contactRequest._id) })
  response.status(201).json({ data: { request: contactRequest } })
}
async function acceptRequestById(request, response, contactRequest) {
  contactRequest.status = 'accepted'; await contactRequest.save()
  await Contact.bulkWrite([{ updateOne: { filter: { owner: contactRequest.from, contact: contactRequest.to }, update: { $setOnInsert: { owner: contactRequest.from, contact: contactRequest.to } }, upsert: true } }, { updateOne: { filter: { owner: contactRequest.to, contact: contactRequest.from }, update: { $setOnInsert: { owner: contactRequest.to, contact: contactRequest.from } }, upsert: true } }])
  request.app.get('io').to(`user:${String(contactRequest.from)}`).emit('contact:accepted', { userId: String(contactRequest.to) })
  response.status(201).json({ data: { request: contactRequest, message: 'Contact request accepted.' } })
}
export async function listRequests(request, response) {
  const incoming = await ContactRequest.find({ to: request.user._id, status: 'pending' }).sort({ createdAt: -1 }).populate('from', projection)
  const outgoing = await ContactRequest.find({ from: request.user._id, status: 'pending' }).sort({ createdAt: -1 }).populate('to', projection)
  response.json({ data: { incoming, outgoing } })
}
export async function respondToRequest(request, response) {
  const requestId = id.parse(request.params.requestId)
  const action = z.enum(['accept', 'reject', 'cancel']).parse(request.body.action)
  const filter = action === 'cancel' ? { _id: requestId, from: request.user._id, status: 'pending' } : { _id: requestId, to: request.user._id, status: 'pending' }
  const item = await ContactRequest.findOne(filter)
  if (!item) throw new AppError(404, 'REQUEST_NOT_FOUND', 'Pending contact request not found.')
  if (action === 'accept') return acceptRequestById(request, response, item)
  item.status = action === 'cancel' ? 'cancelled' : 'rejected'; await item.save()
  response.json({ data: { request: item } })
}
export async function removeContact(request, response) {
  const target = id.parse(request.params.userId)
  await Contact.deleteMany({ $or: [{ owner: request.user._id, contact: target }, { owner: target, contact: request.user._id }] })
  response.json({ data: { message: 'Contact removed.' } })
}
export async function blockUser(request, response) {
  const target = id.parse(request.params.userId)
  if (String(target) === String(request.user._id)) throw new AppError(400, 'INVALID_USER', 'You cannot block yourself.')
  if (!await User.exists({ _id: target })) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
  await Block.updateOne({ blocker: request.user._id, blocked: target }, { $setOnInsert: { blocker: request.user._id, blocked: target } }, { upsert: true })
  await Contact.deleteMany({ $or: [{ owner: request.user._id, contact: target }, { owner: target, contact: request.user._id }] })
  await ContactRequest.updateMany({ $or: [{ from: request.user._id, to: target }, { from: target, to: request.user._id }], status: 'pending' }, { $set: { status: 'cancelled' } })
  request.app.get('io').to(`user:${String(target)}`).emit('user:blocked', { userId: String(request.user._id) })
  response.json({ data: { message: 'User blocked.' } })
}
export async function unblockUser(request, response) {
  await Block.deleteOne({ blocker: request.user._id, blocked: id.parse(request.params.userId) })
  response.json({ data: { message: 'User unblocked.' } })
}
export async function reportUser(request, response) {
  const input = z.object({ userId: id, messageId: id.optional(), reason: z.enum(['spam', 'harassment', 'impersonation', 'unsafe', 'other']), details: z.string().max(1000).optional().default('') }).parse(request.body)
  if (input.userId === String(request.user._id)) throw new AppError(400, 'INVALID_REPORT', 'You cannot report your own account.')
  const Report = (await import('../models/Report.js')).default
  const report = await Report.create({ reporter: request.user._id, reportedUser: input.userId, message: input.messageId, reason: input.reason, details: input.details })
  response.status(201).json({ data: { reportId: String(report._id), message: 'Report submitted.' } })
}
