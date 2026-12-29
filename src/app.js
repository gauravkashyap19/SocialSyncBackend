import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import { rateLimit } from 'express-rate-limit'
import authRouter from './routes/auth.js'
import usersRouter from './routes/users.js'
import conversationsRouter from './routes/conversations.js'
import settingsRouter from './routes/settings.js'
import notificationsRouter from './routes/notifications.js'
import uploadsRouter from './routes/uploads.js'
import communitiesRouter from './routes/communities.js'
import callsRouter from './routes/calls.js'
import healthRouter from './routes/health.js'
import { sendError } from './utils/errors.js'

const app = express()
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',').map((origin) => origin.trim()).filter(Boolean)

app.disable('x-powered-by')
app.use(helmet())
app.use(cors({ origin: allowedOrigins, credentials: true }))
app.use((request, response, next) => {
  const origin = request.get('origin')
  if (origin && !allowedOrigins.includes(origin)) return response.status(403).json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'This origin is not allowed to access the API.' } })
  next()
})
app.use(express.json({ limit: '100kb' }))
app.use(cookieParser())
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false }))
app.use('/api/health', healthRouter)
app.use('/api/auth', authRouter)
app.use('/api/users', usersRouter)
app.use('/api/conversations', conversationsRouter)
app.use('/api/settings', settingsRouter)
app.use('/api/notifications', notificationsRouter)
app.use('/api/uploads', uploadsRouter)
app.use('/api/communities', communitiesRouter)
app.use('/api/calls', callsRouter)
app.use((_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } }))
app.use((error, _request, response, _next) => sendError(response, error))

export default app
