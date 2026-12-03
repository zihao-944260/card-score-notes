/**
 * 微信 code2Session 适配（§6.4）
 * wx.login code → 服务端换 openid
 * appid/secret 从 .env 读，不硬编码
 */
export interface Code2SessionResult {
    openid: string;
    sessionKey?: string;
    unionid?: string;
}
export declare function code2Session(code: string): Promise<Code2SessionResult>;
//# sourceMappingURL=code2Session.d.ts.map