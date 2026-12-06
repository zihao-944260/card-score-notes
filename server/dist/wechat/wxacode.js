"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getQrcode = getQrcode;
exports.deleteRoomQrcode = deleteRoomQrcode;
exports.deleteAllQrcodes = deleteAllQrcodes;
exports.scheduleDailyQrcodeCleanup = scheduleDailyQrcodeCleanup;
/**
 * 微信 wxacode.getUnlimited 适配（§6.4）
 * 生成小程序码（scene=4位房号）；一个房间固定一个文件，成员共享
 * access_token 缓存 + 自动刷新
 */
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const WX_APPID = process.env.WX_APPID || '';
const WX_SECRET = process.env.WX_SECRET || '';
// access_token 缓存
let cachedToken = null;
async function getAccessToken() {
    if (!WX_APPID || !WX_SECRET) {
        throw new Error('未配置 WX_APPID 或 WX_SECRET');
    }
    if (cachedToken && cachedToken.expiresAt > Date.now() + 60000) {
        return cachedToken.token;
    }
    const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(WX_APPID)}&secret=${encodeURIComponent(WX_SECRET)}`;
    const resp = await fetch(url);
    const data = (await resp.json());
    if (!data.access_token) {
        throw new Error(`获取 access_token 失败${data.errcode ? ` (${data.errcode}: ${data.errmsg || '未知错误'})` : ''}`);
    }
    cachedToken = {
        token: data.access_token,
        expiresAt: Date.now() + (data.expires_in || 7200) * 1000
    };
    return cachedToken.token;
}
const QR_CODE_TTL_MS = 24 * 3600 * 1000;
const qrGenerationPromises = new Map();
function qrcodeDir() {
    return path_1.default.join(process.cwd(), 'public', 'qrcodes');
}
function qrcodePath(roomId) {
    return path_1.default.join(qrcodeDir(), `room-${roomId}.png`);
}
function ensureQrcodeDir() {
    const dir = qrcodeDir();
    if (!fs_1.default.existsSync(dir))
        fs_1.default.mkdirSync(dir, { recursive: true });
    return dir;
}
function resultForFile(roomId, requestBaseUrl) {
    const filePath = qrcodePath(roomId);
    const stat = fs_1.default.statSync(filePath);
    const baseUrl = (process.env.BASE_URL || requestBaseUrl).replace(/\/$/, '');
    return {
        imageUrl: `${baseUrl}/public/qrcodes/room-${roomId}.png`,
        expiresAt: new Date(stat.mtimeMs + QR_CODE_TTL_MS).toISOString()
    };
}
/**
 * 生成小程序码（wxacode.getUnlimited）
 * @param roomId 房间 ID，用于生成房间级固定文件名
 * @param scene 4 位房号
 * @returns 图片访问地址 + 过期时间
 */
async function getQrcode(roomId, scene, requestBaseUrl) {
    ensureQrcodeDir();
    if (fs_1.default.existsSync(qrcodePath(roomId)))
        return resultForFile(roomId, requestBaseUrl);
    const existingGeneration = qrGenerationPromises.get(roomId);
    if (existingGeneration)
        return existingGeneration;
    const generation = generateQrcode(roomId, scene, requestBaseUrl);
    qrGenerationPromises.set(roomId, generation);
    try {
        return await generation;
    }
    finally {
        qrGenerationPromises.delete(roomId);
    }
}
async function generateQrcode(roomId, scene, requestBaseUrl) {
    const token = await getAccessToken();
    const url = `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${token}`;
    const body = {
        scene,
        page: 'pages/scan/index',
        check_path: false,
        env_version: process.env.NODE_ENV === 'production' ? 'release' : 'trial'
    };
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const buf = Buffer.from(await resp.arrayBuffer());
    // 微信接口业务错误也可能以 HTTP 200 返回 JSON，不能把错误响应保存成 .png。
    if (!resp.ok || !buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
        const responseText = buf.toString('utf8').slice(0, 500);
        try {
            const data = JSON.parse(responseText);
            if (typeof data.errcode === 'number') {
                throw new Error(`微信小程序码接口失败（${data.errcode}）：${data.errmsg || '未提供错误说明'}`);
            }
        }
        catch (err) {
            if (err instanceof Error && err.message.startsWith('微信小程序码接口失败'))
                throw err;
        }
        throw new Error(`微信小程序码接口返回非图片响应（HTTP ${resp.status}）`);
    }
    // 一个房间只保留一个二维码文件，所有成员复用同一地址。
    ensureQrcodeDir();
    const fileName = `room-${roomId}.png`;
    const filePath = qrcodePath(roomId);
    fs_1.default.writeFileSync(filePath, buf);
    const baseUrl = (process.env.BASE_URL || requestBaseUrl).replace(/\/$/, '');
    const expiresAt = new Date(Date.now() + QR_CODE_TTL_MS).toISOString();
    return {
        imageUrl: `${baseUrl}/public/qrcodes/${fileName}`,
        expiresAt
    };
}
function deleteRoomQrcode(roomId) {
    const filePath = qrcodePath(roomId);
    if (fs_1.default.existsSync(filePath))
        fs_1.default.unlinkSync(filePath);
}
function deleteAllQrcodes() {
    const dir = qrcodeDir();
    if (!fs_1.default.existsSync(dir))
        return;
    for (const name of fs_1.default.readdirSync(dir)) {
        if (name.endsWith('.png'))
            fs_1.default.unlinkSync(path_1.default.join(dir, name));
    }
}
function scheduleDailyQrcodeCleanup() {
    const now = new Date();
    const nextMidnight = new Date(now);
    nextMidnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(() => {
        deleteAllQrcodes();
        scheduleDailyQrcodeCleanup();
    }, nextMidnight.getTime() - now.getTime());
    timer.unref?.();
    return timer;
}
//# sourceMappingURL=wxacode.js.map