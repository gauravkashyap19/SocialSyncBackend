import 'dotenv/config'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import app from './app.js'
import { connectDatabase } from './config/database.js'
import { configureSocket } from './sockets/index.js'

const port = Number(process.env.PORT || 4000)
const origins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((origin) => origin.trim()).filter(Boolean)
const server = createServer(app)
const io = new Server(server, { cors: { origin: origins, credentials: true }, transports: ['websocket', 'polling'] })
configureSocket(io)

await connectDatabase()
server.listen(port, () => console.info(`SocialSync API listening on port ${port}.`))

async function shutdown(signal) {
  console.info(`${signal} received; closing server.`)
  io.close()
  server.close(async () => {
    const mongoose = await import('mongoose')
    await mongoose.default.disconnect()
    process.exit(0)
  })
}

process.once('SIGINT', () => shutdown('SIGINT'))
process.once('SIGTERM', () => shutdown('SIGTERM'))
