import { getPrisma } from '../db/prisma'

const where = { id: 1 }
const select = { lanModeEnabled: true, updatedAt: true, updatedBy: true }

export async function readMiniProgramConfig() {
  const config = await getPrisma().miniProgramConfig.findUnique({ where, select })
  return (
    config ?? {
      lanModeEnabled: process.env.DISABLE_SERVER_ROOMS === 'true',
      updatedAt: null,
      updatedBy: null,
    }
  )
}

export function saveMiniProgramConfig(lanModeEnabled: boolean, updatedBy: string) {
  const settings = { lanModeEnabled, updatedBy }
  return getPrisma().miniProgramConfig.upsert({
    where,
    select,
    create: { ...where, ...settings },
    update: settings,
  })
}

export async function roomCapabilities() {
  try {
    const { lanModeEnabled } = await readMiniProgramConfig()
    return lanModeEnabled
      ? { serverRoomsAvailable: false, reason: 'server_rooms_disabled' }
      : { serverRoomsAvailable: true }
  } catch (error) {
    console.error('[GET /api/capabilities] database unavailable:', error)
    return { serverRoomsAvailable: false, reason: 'database_unavailable' }
  }
}
