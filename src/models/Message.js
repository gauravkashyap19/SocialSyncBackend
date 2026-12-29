import mongoose from 'mongoose'

const attachmentSchema = new mongoose.Schema({
  url: { type: String, required: true }, publicId: { type: String, default: '' },
  name: { type: String, required: true, maxlength: 180 }, mimeType: { type: String, required: true, maxlength: 120 },
  size: { type: Number, required: true, min: 0, max: 20 * 1024 * 1024 },
}, { _id: false })
const reactionSchema = new mongoose.Schema({ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, emoji: { type: String, required: true, maxlength: 16 } }, { _id: false })
const receiptSchema = new mongoose.Schema({ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, deliveredAt: Date, readAt: Date }, { _id: false })

const messageSchema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  text: { type: String, default: '', maxlength: 10000 },
  attachments: { type: [attachmentSchema], default: [] },
  replyTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
  forwardedFrom: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
  reactions: { type: [reactionSchema], default: [] },
  receipts: { type: [receiptSchema], default: [] },
  pinnedAt: { type: Date, default: null },
  editedAt: { type: Date, default: null },
  deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  deletedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false })

messageSchema.index({ conversation: 1, createdAt: -1, _id: -1 })
messageSchema.index({ sender: 1, createdAt: -1 })
messageSchema.index({ text: 'text' })
export default mongoose.model('Message', messageSchema)
