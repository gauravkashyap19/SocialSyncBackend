import mongoose from 'mongoose'

const schema = new mongoose.Schema({ blocker: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, blocked: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true } }, { timestamps: true, versionKey: false })
schema.index({ blocker: 1, blocked: 1 }, { unique: true })
export default mongoose.model('Block', schema)
