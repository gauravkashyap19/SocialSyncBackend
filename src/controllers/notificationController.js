import { z } from 'zod'
import Notification from '../models/Notification.js'
import { AppError } from '../utils/errors.js'

export async function listNotifications(request, response) {
  const limit = z.coerce.number().int().min(1).max(100).default(40).parse(request.query.limit)
  const before = request.query.before ? new Date(z.string().datetime().parse(request.query.before)) : null
  const notifications = await Notification.find({ recipient: request.user._id, ...(before ? { createdAt: { $lt: before } } : {}) }).sort({ createdAt: -1 }).limit(limit).populate('actor', 'username displayName avatarUrl').populate('conversation', 'kind title').populate('message', 'text')
  const unreadCount = await Notification.countDocuments({ recipient: request.user._id, readAt: null })
  response.json({ data: { notifications, unreadCount } })
}
export async function markNotification(request, response) {
  const notification = await Notification.findOne({ _id: request.params.id, recipient: request.user._id })
  if (!notification) throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.')
  notification.readAt = new Date(); await notification.save()
  response.json({ data: { notification } })
}
export async function markAllNotifications(request, response) {
  await Notification.updateMany({ recipient: request.user._id, readAt: null }, { $set: { readAt: new Date() } })
  response.json({ data: { message: 'Notifications marked as read.' } })
}
export async function deleteNotification(request, response) {
  await Notification.deleteOne({ _id: request.params.id, recipient: request.user._id })
  response.json({ data: { message: 'Notification deleted.' } })
}
