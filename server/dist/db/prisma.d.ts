/**
 * Prisma Client 单例（§6.1 db/）
 */
import { PrismaClient } from '@prisma/client';
export declare function getPrisma(): PrismaClient;
/** 优雅停机时断开连接 */
export declare function disconnectPrisma(): Promise<void>;
//# sourceMappingURL=prisma.d.ts.map