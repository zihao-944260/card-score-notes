export interface QrcodeResult {
    imageUrl: string;
    expiresAt: string;
}
/**
 * 生成小程序码（wxacode.getUnlimited）
 * @param roomId 房间 ID，用于生成房间级固定文件名
 * @param scene 4 位房号
 * @returns 图片访问地址 + 过期时间
 */
export declare function getQrcode(roomId: string, scene: string, requestBaseUrl: string): Promise<QrcodeResult>;
export declare function deleteRoomQrcode(roomId: string): void;
export declare function deleteAllQrcodes(): void;
export declare function scheduleDailyQrcodeCleanup(): ReturnType<typeof setTimeout>;
//# sourceMappingURL=wxacode.d.ts.map