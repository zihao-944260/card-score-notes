/**
 * 房间 WebSocket 频道（§6.3）
 * 握手鉴权（JWT+成员校验），服务端事件广播，心跳 ping/pong
 * 客户端不在 WS 上写数据（写走 REST）
 */
import type { WebSocketServer } from 'ws';
/** 初始化 WS 服务端（在 index.ts 中调用） */
export declare function init(wss: WebSocketServer): void;
/**
 * 广播事件到指定房间的所有在线客户端（§6.3 服务端→客户端事件）
 * 在 REST 路由写库后调用
 */
export declare function broadcastToRoom(roomId: string, event: string, payload: Record<string, unknown>): void;
/** 关闭所有连接（优雅停机） */
export declare function closeAll(): void;
//# sourceMappingURL=roomChannel.d.ts.map