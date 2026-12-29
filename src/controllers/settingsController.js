import { z } from 'zod'
import UserSettings from '../models/UserSettings.js'

const schema = z.object({
  privacy: z.object({ lastSeen: z.enum(['everyone', 'contacts', 'nobody']).optional(), onlineStatus: z.enum(['everyone', 'contacts', 'nobody']).optional(), readReceipts: z.boolean().optional(), profileVisibility: z.enum(['everyone', 'contacts']).optional(), messagePermission: z.enum(['everyone', 'contacts']).optional() }).optional(),
  notifications: z.object({ messages: z.boolean().optional(), groups: z.boolean().optional(), sound: z.boolean().optional() }).optional(),
  appearance: z.object({ theme: z.enum(['light', 'dark', 'system']).optional(), fontSize: z.enum(['small', 'medium', 'large']).optional(), wallpaper: z.string().max(1000).optional() }).optional(),
  chat: z.object({ enterToSend: z.boolean().optional(), messagePreviews: z.boolean().optional(), autoDownload: z.boolean().optional() }).optional(),
})
export async function getSettings(request, response) {
  const settings = await UserSettings.findOneAndUpdate({ user: request.user._id }, { $setOnInsert: { user: request.user._id } }, { upsert: true, new: true, setDefaultsOnInsert: true })
  response.json({ data: { settings } })
}
export async function updateSettings(request, response) {
  const input = schema.parse(request.body)
  const updates = Object.fromEntries(Object.entries(input).flatMap(([section, values]) => Object.entries(values || {}).map(([key, value]) => [`${section}.${key}`, value])))
  if (!Object.keys(updates).length) return response.status(400).json({ error: { code: 'EMPTY_UPDATE', message: 'Provide a setting to update.' } })
  const settings = await UserSettings.findOneAndUpdate({ user: request.user._id }, { $set: updates, $setOnInsert: { user: request.user._id } }, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true })
  response.json({ data: { settings } })
}
