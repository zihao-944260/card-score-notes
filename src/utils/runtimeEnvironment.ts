export type MiniProgramVersion = 'develop' | 'trial' | 'release'

let debugVersion: MiniProgramVersion | null = null

export function getActualVersion(): MiniProgramVersion {
  try {
    if (typeof wx !== 'undefined') {
      const version = wx.getAccountInfoSync().miniProgram.envVersion
      if (version === 'develop' || version === 'trial' || version === 'release') return version
      return 'release'
    }
  } catch {
    // 本地非微信运行环境使用构建模式兜底。
  }
  return process.env.NODE_ENV === 'development' ? 'develop' : 'release'
}

export function getEffectiveVersion(): MiniProgramVersion {
  const actualVersion = getActualVersion()
  return actualVersion === 'release' ? 'release' : (debugVersion ?? actualVersion)
}

export function usesLocalApi(version = getEffectiveVersion()): boolean {
  return version === 'develop'
}

/**
 * 调试入口只认运行时 envVersion：开发者工具/真机调试为 develop，体验版为 trial，
 * 已发布的正式版为 release。不用构建期 NODE_ENV 判断，避免上传 dev 产物时把正式版一起放开。
 */
export function isDebugEnvironment(): boolean {
  return getActualVersion() !== 'release'
}

/** 仅开发版和体验版可在本次运行中模拟版本；正式版始终使用线上接口。 */
export function setDebugVersion(version: MiniProgramVersion): boolean {
  if (getActualVersion() === 'release') return false
  debugVersion = version
  return true
}
