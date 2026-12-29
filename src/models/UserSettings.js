import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  privacy: { lastSeen: { type: String, enum: ['everyone', 'contacts', 'nobody'], default: 'contacts' }, onlineStatus: { type: String, enum: ['everyone', 'contacts', 'nobody'], default: 'everyone' }, readReceipts: { type: Boolean, default: true }, profileVisibility: { type: String, enum: ['everyone', 'contacts'], default: 'everyone' }, messagePermission: { type: String, enum: ['everyone', 'contacts'], default: 'everyone' } },
  notifications: { messages: { type: Boolean, default: true }, groups: { type: Boolean, default: true }, sound: { type: Boolean, default: true } },
  appearance: { theme: { type: String, enum: ['light', 'dark', 'system'], default: 'system' }, fontSize: { type: String, enum: ['small', 'medium', 'large'], default: 'medium' }, wallpaper: { type: String, default: '' } },
  chat: { enterToSend: { type: Boolean, default: true }, messagePreviews: { type: Boolean, default: true }, autoDownload: { type: Boolean, default: false } },
}, { timestamps: true, versionKey: false })
export default mongoose.model('UserSettings', schema)
