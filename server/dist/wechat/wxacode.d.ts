export interface QrcodeResult {
    imageUrl: string;
    expiresAt: string;
}
/**
 * 生成小程序码（wxacode.getUnlimited）
 * @param scene 4 位房号
 * @returns base64 图片 + 过期时间
 */
export declare function getQrcode(scene: string): Promise<QrcodeResult>;
//# sourceMappingURL=wxacode.d.ts.map