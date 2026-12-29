import mongoose from 'mongoose'

let retryTimer
let retryDelayMs = 2000

function retryConnection(uri) {
  if (retryTimer || !uri) return
  retryTimer = setTimeout(async () => {
    retryTimer = undefined
    await connectDatabase(uri)
  }, retryDelayMs)
  retryTimer.unref?.()
  retryDelayMs = Math.min(retryDelayMs * 2, 60000)
}

export async function connectDatabase(uri = process.env.MONGODB_URI) {
  if (!uri) {
    console.info('MONGODB_URI is not configured; database-backed routes remain unavailable.')
    return false
  }

  mongoose.set('strictQuery', true)
  mongoose.connection.on('disconnected', () => console.warn('MongoDB disconnected; the driver will reconnect automatically.'))
  mongoose.connection.on('error', (error) => console.error('MongoDB connection error:', error.message))
  mongoose.connection.on('connected', () => { retryDelayMs = 2000; if (retryTimer) clearTimeout(retryTimer); retryTimer = undefined })

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, maxPoolSize: 10 })
    console.info('MongoDB connected.')
    return true
  } catch (error) {
    console.error('MongoDB initial connection failed:', error.message)
    retryConnection(uri)
    return false
  }
}
