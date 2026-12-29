import mongoose from 'mongoose'

const memberSchema = new mongoose.Schema({ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' }, joinedAt: { type: Date, default: Date.now } }, { _id: false })
const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  slug: { type: String, required: true, unique: true, lowercase: true, match: /^[a-z0-9-]+$/ },
  description: { type: String, default: '', maxlength: 500 },
  imageUrl: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  members: { type: [memberSchema], default: [] },
  conversations: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Conversation' }],
  inviteCode: { type: String, unique: true, sparse: true, select: false },
}, { timestamps: true, versionKey: false })
schema.index({ 'members.user': 1, updatedAt: -1 })
export default mongoose.model('Community', schema)
