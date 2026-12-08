"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseImages = parseImages;
const maxBytes = 2 * 1024 * 1024;
function imageFormat(data) {
    if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])))
        return 'jpeg';
    if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
        return 'png';
    if (['GIF87a', 'GIF89a'].includes(data.toString('ascii', 0, 6)))
        return 'gif';
    if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP')
        return 'webp';
}
function parseImages(images) {
    if (!Array.isArray(images) || images.length > 3)
        throw new Error('最多上传 3 张图片');
    return images.map((encoded, position) => {
        if (typeof encoded !== 'string' || encoded.length > 4 * Math.ceil(maxBytes / 3))
            throw new Error('每张图片不能超过 2 MB');
        const data = Buffer.from(encoded, 'base64');
        if (data.length > maxBytes)
            throw new Error('每张图片不能超过 2 MB');
        const format = imageFormat(data);
        if (!format || data.toString('base64') !== encoded)
            throw new Error('请选择 JPG、PNG、GIF 或 WebP 图片');
        return { position, format, data };
    });
}
//# sourceMappingURL=images.js.map