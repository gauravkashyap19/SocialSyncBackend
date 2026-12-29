import mongoose from 'mongoose'

const memberSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
  joinedAt: { type: Date, default: Date.now },
  mutedUntil: { type: Date, default: null },
  archivedAt: { type: Date, default: null },
  pinnedAt: { type: Date, default: null },
  hiddenAt: { type: Date, default: null },
  unreadCount: { type: Number, default: 0, min: 0 },
  lastReadAt: { type: Date, default: null },
}, { _id: false })

const conversationSchema = new mongoose.Schema({
  kind: { type: String, enum: ['direct', 'group', 'channel'], required: true },
  title: { type: String, trim: true, maxlength: 80, default: '' },
  description: { type: String, trim: true, maxlength: 500, default: '' },
  imageUrl: { type: String, default: '' },
  isPublic: { type: Boolean, default: false },
  members: { type: [memberSchema], validate: [(members) => members.length >= 1 && members.length <= 500, 'Conversation member limit reached.'] },
  directKey: { type: String, unique: true, sparse: true, select: false },
  lastMessage: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  inviteCode: { type: String, unique: true, sparse: true, select: false },
}, { timestamps: true, versionKey: false })

conversationSchema.index({ 'members.user': 1, updatedAt: -1 })
conversationSchema.index({ kind: 1, isPublic: 1, updatedAt: -1 })
export default mongoose.model('Conversation', conversationSchema)
