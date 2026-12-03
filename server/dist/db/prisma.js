/**
 * Prisma Client 单例（§6.1 db/）
 */
import { PrismaClient } from '@prisma/client';
let prisma = null;
export function getPrisma() {
    if (!prisma) {
        prisma = new PrismaClient();
    }
    return prisma;
}
/** 优雅停机时断开连接 */
export async function disconnectPrisma() {
    if (prisma) {
        await prisma.$disconnect();
        prisma = null;
    }
}
//# sourceMappingURL=prisma.js.map