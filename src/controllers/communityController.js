import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import Community from '../models/Community.js'
import User from '../models/User.js'
import Conversation from '../models/Conversation.js'
import { AppError } from '../utils/errors.js'

const id = z.string().regex(/^[a-f\d]{24}$/i)
function roleFor(community, userId) { return community.members.find((member) => String(member.user) === String(userId))?.role }
async function getCommunity(slug, userId) {
  const community = await Community.findOne({ slug }).populate('conversations', 'kind title description imageUrl isPublic members')
  if (!community || !roleFor(community, userId)) throw new AppError(404, 'COMMUNITY_NOT_FOUND', 'Community not found.')
  return community
}
function adminOnly(community, userId) { if (!['owner', 'admin'].includes(roleFor(community, userId))) throw new AppError(403, 'FORBIDDEN', 'Community administrators only.') }
export async function createCommunity(request, response) {
  const input = z.object({ name: z.string().trim().min(2).max(80), slug: z.string().trim().toLowerCase().min(3).max(40).regex(/^[a-z0-9-]+$/), description: z.string().max(500).optional().default('') }).parse(request.body)
  const community = await Community.create({ ...input, createdBy: request.user._id, inviteCode: randomBytes(10).toString('hex'), members: [{ user: request.user._id, role: 'owner' }] })
  response.status(201).json({ data: { community } })
}
export async function listCommunities(request, response) {
  const communities = await Community.find({ 'members.user': request.user._id }).sort({ updatedAt: -1 }).limit(100).select('name slug description imageUrl members conversations')
  response.json({ data: { communities } })
}
export async function discoverCommunities(request, response) {
  const q = z.string().trim().max(80).optional().parse(request.query.q)
  const filter = q ? { $or: [{ name: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }, { description: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }] } : {}
  const communities = await Community.find(filter).sort({ updatedAt: -1 }).limit(40).select('name slug description imageUrl members')
  response.json({ data: { communities: communities.map((community) => ({ ...community.toObject(), memberCount: community.members.length, joined: community.members.some((member) => String(member.user) === String(request.user._id)) })) } })
}
export async function updateCommunity(request, response) {
  const community = await getCommunity(request.params.slug, request.user._id); adminOnly(community, request.user._id)
  const input = z.object({ name: z.string().trim().min(2).max(80).optional(), description: z.string().max(500).optional(), imageUrl: z.string().url().max(1000).optional() }).parse(request.body)
  Object.assign(community, input); await community.save()
  response.json({ data: { community } })
}
export async function addCommunityConversation(request, response) {
  const community = await getCommunity(request.params.slug, request.user._id); adminOnly(community, request.user._id)
  const conversationId = id.parse(request.params.conversationId)
  const conversation = await Conversation.findOne({ _id: conversationId, 'members.user': request.user._id, kind: { $in: ['group', 'channel'] } })
  if (!conversation) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Group or channel not found.')
  if (!community.conversations.some((item) => String(item._id || item) === conversationId)) community.conversations.push(conversationId)
  await community.save(); response.json({ data: { community } })
}
export async function inviteToCommunity(request, response) {
  const community = await Community.findOne({ slug: request.params.slug }).select('+inviteCode members')
  if (!community) throw new AppError(404, 'COMMUNITY_NOT_FOUND', 'Community not found.')
  const inviteCode = z.string().length(20).parse(request.params.inviteCode)
  if (community.inviteCode !== inviteCode) throw new AppError(403, 'INVALID_INVITE', 'Invite link is invalid.')
  if (!community.members.some((item) => String(item.user) === String(request.user._id))) community.members.push({ user: request.user._id })
  await community.save(); response.json({ data: { community: { name: community.name, slug: community.slug, description: community.description } } })
}
export async function leaveCommunity(request, response) {
  const community = await getCommunity(request.params.slug, request.user._id)
  if (roleFor(community, request.user._id) === 'owner') throw new AppError(400, 'OWNER_CANNOT_LEAVE', 'Transfer ownership before leaving the community.')
  community.members = community.members.filter((item) => String(item.user) !== String(request.user._id)); await community.save()
  response.json({ data: { message: 'You left the community.' } })
}
export async function addCommunityMember(request, response) {
  const community = await getCommunity(request.params.slug, request.user._id); adminOnly(community, request.user._id)
  const userId = id.parse(request.params.userId)
  if (!await User.exists({ _id: userId })) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
  if (!community.members.some((item) => String(item.user) === userId)) community.members.push({ user: userId })
  await community.save(); response.json({ data: { message: 'Member added.' } })
}
