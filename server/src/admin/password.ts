/**
 * 管理员密码哈希（技术方案 §7.3）
 * 用 Node 内置 crypto.scrypt，不给 server 增加新依赖。
 * 编码格式：scrypt$N$r$p$<saltHex>$<hashHex> —— 参数写进串里，将来换参数可平滑升级。
 */
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'crypto'

const KEY_LENGTH = 64
const SALT_LENGTH = 16
/** N=2^15, r=8, p=1 需要 128*r*N = 32MB；Node 默认 maxmem 正好是 32MB，会直接抛错，所以抬到 64MB（§7.3） */
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

/**
 * 手写 Promise 包装而不是 promisify(scrypt)：
 * @types/node 的 promisify 推不到带 ScryptOptions 的那个重载，会报参数个数不匹配。
 */
function scryptKey(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, derived) => {
      if (err) reject(err)
      else resolve(derived)
    })
  })
}

export const PASSWORD_MIN_LENGTH = 10
export const PASSWORD_MAX_LENGTH = 72

export function passwordLengthError(): string | null {
  return `密码长度需在 ${PASSWORD_MIN_LENGTH} 至 ${PASSWORD_MAX_LENGTH} 个字符之间`
}

export function validatePasswordStrength(plain: string): string | null {
  if (typeof plain !== 'string') return passwordLengthError()
  if (plain.length < PASSWORD_MIN_LENGTH || plain.length > PASSWORD_MAX_LENGTH) {
    return passwordLengthError()
  }
  return null
}

export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH)
  const derived = await scryptKey(plain, salt, KEY_LENGTH, PARAMS)
  return [
    'scrypt',
    String(PARAMS.N),
    String(PARAMS.r),
    String(PARAMS.p),
    salt.toString('hex'),
    derived.toString('hex'),
  ].join('$')
}

/**
 * 校验时对存量串里记录的参数重算，因此旧参数写的口令在升级参数后仍可登录。
 * 任何解析失败都返回 false，不抛错——调用方只需要一个布尔结论。
 */
export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = typeof stored === 'string' ? stored.split('$') : []
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false

  const n = Number.parseInt(parts[1], 10)
  const r = Number.parseInt(parts[2], 10)
  const p = Number.parseInt(parts[3], 10)
  const salt = Buffer.from(parts[4], 'hex')
  const expected = Buffer.from(parts[5], 'hex')
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p)) return false
  if (salt.length === 0 || expected.length === 0) return false

  try {
    const derived = await scryptKey(plain, salt, expected.length, {
      N: n,
      r,
      p,
      // 老参数可能比当前更大，给足余量；仍失败则按不匹配处理
      maxmem: Math.max(PARAMS.maxmem, 128 * r * n + 8 * 1024 * 1024),
    })
    return derived.length === expected.length && timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}
