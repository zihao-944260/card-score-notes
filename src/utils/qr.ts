import qrcode from 'qrcode-generator'

/** 保留四格静区，整张图片等比缩放，避免矩阵超出弹窗。 */
export function createQrImage(value: string): string {
  const code = qrcode(0, 'M')
  code.addData(value, 'Byte')
  code.make()
  return code.createDataURL(6, 24)
}
