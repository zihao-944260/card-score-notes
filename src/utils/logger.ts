/**
 * 轻量日志工具（替代 Decide 的 logger，简化版）
 */
const PREFIX = '[card]'

export function log(level: string, ...args: unknown[]): void {
  if (process.env.NODE_ENV === 'development') {
    console.log(`${PREFIX} [${level}]`, ...args)
  }
}

export const logger = {
  debug: (...args: unknown[]) => log('DEBUG', ...args),
  info: (...args: unknown[]) => log('INFO', ...args),
  warn: (...args: unknown[]) => log('WARN', ...args),
  error: (...args: unknown[]) => log('ERROR', ...args),
}
