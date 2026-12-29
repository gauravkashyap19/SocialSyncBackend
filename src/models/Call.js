import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
  caller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  callee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  media: { type: String, enum: ['audio', 'video'], required: true },
  status: { type: String, enum: ['ringing', 'accepted', 'rejected', 'missed', 'ended', 'failed'], default: 'ringing' },
  startedAt: { type: Date, default: Date.now },
  answeredAt: Date,
  endedAt: Date,
  durationSeconds: { type: Number, default: 0 },
}, { timestamps: true, versionKey: false })
schema.index({ caller: 1, createdAt: -1 })
schema.index({ callee: 1, createdAt: -1 })
export default mongoose.model('Call', schema)
