import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reportedUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  message: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
  reason: { type: String, enum: ['spam', 'harassment', 'impersonation', 'unsafe', 'other'], required: true },
  details: { type: String, maxlength: 1000, default: '' },
  status: { type: String, enum: ['open', 'reviewed', 'closed'], default: 'open' },
}, { timestamps: true, versionKey: false })
schema.index({ status: 1, createdAt: 1 })
export default mongoose.model('Report', schema)
