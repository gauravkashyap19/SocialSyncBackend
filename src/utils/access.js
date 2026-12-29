import Conversation from '../models/Conversation.js'
import Block from '../models/Block.js'
import mongoose from 'mongoose'
import { AppError } from './errors.js'

export async function memberConversation(id, userId) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(400, 'INVALID_ID', 'Invalid conversation id.')
  const conversation = await Conversation.findOne({ _id: id, 'members.user': userId })
  if (!conversation) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.')
  return conversation
}
export function memberRole(conversation, userId) { return conversation.members.find((member) => String(member.user) === String(userId))?.role }
export function requireAdmin(conversation, userId) { if (!['owner', 'admin'].includes(memberRole(conversation, userId))) throw new AppError(403, 'FORBIDDEN', 'Only conversation administrators can do that.') }
export async function assertNotBlocked(userId, otherUserId) {
  if (await Block.exists({ $or: [{ blocker: userId, blocked: otherUserId }, { blocker: otherUserId, blocked: userId }] })) throw new AppError(403, 'USER_BLOCKED', 'This action is unavailable because one of the users has blocked the other.')
}
