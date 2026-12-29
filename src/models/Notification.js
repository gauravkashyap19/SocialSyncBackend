import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  type: { type: String, enum: ['message', 'contact_request', 'group_invite', 'mention', 'reply', 'reaction', 'announcement', 'call'], required: true },
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', default: null },
  message: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
  text: { type: String, maxlength: 200, default: '' },
  readAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false })
schema.index({ recipient: 1, createdAt: -1 })
schema.index({ recipient: 1, readAt: 1 })
export default mongoose.model('Notification', schema)
