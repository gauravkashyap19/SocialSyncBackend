import { z } from 'zod'
import Call from '../models/Call.js'

export async function listCalls(request, response) {
  const calls = await Call.find({ $or: [{ caller: request.user._id }, { callee: request.user._id }] }).sort({ createdAt: -1 }).limit(100).populate('caller', 'username displayName avatarUrl').populate('callee', 'username displayName avatarUrl').populate('conversation', 'kind title')
  response.json({ data: { calls } })
}
export async function endCall(request, response) {
  const id = z.string().regex(/^[a-f\d]{24}$/i).parse(request.params.callId)
  const call = await Call.findOne({ _id: id, $or: [{ caller: request.user._id }, { callee: request.user._id }] })
  if (!call) return response.status(404).json({ error: { code: 'CALL_NOT_FOUND', message: 'Call not found.' } })
  if (['ringing', 'accepted'].includes(call.status)) {
    call.status = call.answeredAt ? 'ended' : 'missed'; call.endedAt = new Date(); call.durationSeconds = call.answeredAt ? Math.floor((call.endedAt - call.answeredAt) / 1000) : 0; await call.save()
    request.app.get('io').to(`user:${String(call.caller)}`).to(`user:${String(call.callee)}`).emit('call:ended', { callId: String(call._id), status: call.status, durationSeconds: call.durationSeconds })
  }
  response.json({ data: { call } })
}
