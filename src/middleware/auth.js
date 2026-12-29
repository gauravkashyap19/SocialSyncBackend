import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import { AppError, asyncHandler } from '../utils/errors.js'

export function issueAccessToken(user) {
  const secret = process.env.JWT_ACCESS_SECRET
  if (!secret || secret.length < 32) throw new AppError(503, 'AUTH_NOT_CONFIGURED', 'Authentication secrets have not been configured.')
  return jwt.sign({ sub: String(user._id), username: user.username }, secret, { expiresIn: process.env.ACCESS_TOKEN_TTL || '15m', issuer: 'socialsync-api', audience: 'socialsync-client' })
}

export const requireAuth = asyncHandler(async (request, _response, next) => {
  const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) throw new AppError(401, 'AUTH_REQUIRED', 'Sign in to continue.')
  try {
    const claims = jwt.verify(token, process.env.JWT_ACCESS_SECRET, { issuer: 'socialsync-api', audience: 'socialsync-client' })
    const user = await User.findById(claims.sub).select('username displayName email avatarUrl disabledAt emailVerifiedAt')
    if (!user || user.disabledAt || !user.emailVerifiedAt) throw new AppError(401, 'AUTH_REQUIRED', 'Your session is no longer valid.')
    request.user = user
    next()
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError(401, 'AUTH_REQUIRED', 'Your session has expired. Please sign in again.')
  }
})
