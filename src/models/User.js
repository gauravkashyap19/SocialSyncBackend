import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254, index: true },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true, minlength: 3, maxlength: 30, match: /^[a-z0-9_]+$/ },
  displayName: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
  passwordHash: { type: String, required: true, select: false },
  bio: { type: String, default: '', maxlength: 280 },
  avatarUrl: { type: String, default: '' },
  coverUrl: { type: String, default: '' },
  emailVerifiedAt: { type: Date, default: null },
  verificationTokenHash: { type: String, select: false },
  verificationExpiresAt: { type: Date, select: false },
  resetTokenHash: { type: String, select: false },
  resetExpiresAt: { type: Date, select: false },
  statusText: { type: String, default: '', maxlength: 80 },
  lastSeenAt: { type: Date, default: Date.now },
  disabledAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false })

userSchema.index({ username: 'text', displayName: 'text' })
export default mongoose.model('User', userSchema)
