/**
 * 创建/重置后台管理员账号（技术方案 §5.2）
 *
 * 后台没有注册接口，账号只能由本脚本产生。密码交互式读取且不回显，
 * 不作为参数传递——避免明文进 shell history 或聊天记录。
 *
 * 前置：先跑迁移并构建（脚本复用 dist/admin/password.js，避免两处哈希实现漂移）
 *   cd server && yarn prisma migrate deploy && yarn build
 * 用法：
 *   node scripts/seed-admin.mjs --username duan --display-name 老段
 *   node scripts/seed-admin.mjs --username duan --reset
 */
import 'dotenv/config'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const compiledPassword = path.join(here, '..', 'dist', 'admin', 'password.js')

if (!existsSync(compiledPassword)) {
  console.error('[seed-admin] 找不到 dist/admin/password.js，先执行：yarn build')
  process.exit(1)
}

const { hashPassword, validatePasswordStrength } = await import(
  pathToFileURL(compiledPassword).href
)
const { PrismaClient } = await import('@prisma/client')

function argValue(name) {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return ''
  const next = process.argv[index + 1] || ''
  return next.startsWith('--') ? '' : next
}

const username = argValue('username')
const displayName = argValue('display-name') || username
const reset = process.argv.includes('--reset')

if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) {
  console.error('[seed-admin] 用户名需为 3–32 位字母、数字、点、下划线或短横线')
  console.error('  示例：node scripts/seed-admin.mjs --username duan')
  process.exit(1)
}
if (username.toLowerCase() === 'admin') {
  console.error('[seed-admin] 拒绝用 admin 作用户名：公网爆破字典第一个就试它（§12.3）')
  process.exit(1)
}
if (displayName.length > 32) {
  console.error('[seed-admin] 显示名最长 32 个字符')
  process.exit(1)
}

/** 原始模式读一行且不回显；只接受可打印字符，Ctrl+C 取消 */
function readHidden(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('密码必须交互式输入，不接受管道或环境变量传入'))
      return
    }
    const stdin = process.stdin
    let value = ''
    const cleanup = () => {
      stdin.removeListener('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
    }
    const onData = (buf) => {
      for (const ch of buf.toString('utf8')) {
        const code = ch.charCodeAt(0)
        if (code === 13 || code === 10) {
          cleanup()
          process.stdout.write('\n')
          resolve(value)
          return
        }
        if (code === 3) {
          cleanup()
          process.stdout.write('\n')
          reject(new Error('已取消'))
          return
        }
        if (code === 8 || code === 127) {
          value = value.slice(0, -1)
          continue
        }
        if (code >= 32) value += ch
      }
    }
    process.stdout.write(question)
    stdin.setRawMode(true)
    stdin.resume()
    stdin.on('data', onData)
  })
}

const prisma = new PrismaClient()

try {
  const existing = await prisma.adminUser.findUnique({ where: { username } })
  if (existing && !reset) {
    console.error(`[seed-admin] 账号 ${username} 已存在（重置密码请加 --reset）`)
    process.exitCode = 1
  } else {
    const password = await readHidden('输入密码（不回显）：')
    const weak = validatePasswordStrength(password)
    if (weak) {
      console.error(`[seed-admin] ${weak}`)
      process.exitCode = 1
    } else if ((await readHidden('再输入一次：')) !== password) {
      console.error('[seed-admin] 两次输入不一致')
      process.exitCode = 1
    } else {
      const passwordHash = await hashPassword(password)
      if (existing) {
        await prisma.adminUser.update({
          where: { id: existing.id },
          // 推后 credentialsChangedAt：该账号此前签发的 token 全部作废
          data: {
            passwordHash,
            displayName,
            failedCount: 0,
            lockedUntil: null,
            credentialsChangedAt: new Date(),
          },
        })
        console.log(`[seed-admin] 已重置 ${username}`)
      } else {
        await prisma.adminUser.create({ data: { username, displayName, passwordHash } })
        console.log(`[seed-admin] 已创建 ${username}`)
      }
    }
  }
} catch (err) {
  console.error('[seed-admin] 失败:', err instanceof Error ? err.message : err)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
