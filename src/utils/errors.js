export class AppError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code }
}

export const asyncHandler = (handler) => (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)

export function sendError(response, error) {
  if (error?.name === 'ZodError') {
    return response.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Please check the submitted fields.', fields: error.issues.map(({ path, message }) => ({ field: path.join('.'), message })) } })
  }
  if (error?.code === 11000) return response.status(409).json({ error: { code: 'CONFLICT', message: 'That value is already in use.' } })
  const status = error.status || 500
  if (status >= 500) console.error('Unhandled request error:', error.message)
  return response.status(status).json({ error: { code: error.code || 'SERVER_ERROR', message: status >= 500 ? 'The request could not be completed.' : error.message } })
}
