"use strict";
function formatCent(cent) {
  const yuan = Math.trunc(cent / 100);
  const remainder = cent % 100;
  if (remainder === 0)
    return String(yuan);
  return `${yuan}.${String(remainder).padStart(2, "0")}`;
}
function formatNetCent(cent) {
  if (cent === 0)
    return "0";
  const sign = cent > 0 ? "+" : "-";
  return `${sign}${formatCent(Math.abs(cent))}`;
}
function formatMoney(cent) {
  return `¥${formatCent(cent)}`;
}
function formatSignedMoney(cent) {
  if (cent === 0)
    return "¥0";
  const sign = cent > 0 ? "+" : "-";
  return `${sign}¥${formatCent(Math.abs(cent))}`;
}
function formatDateTime(iso) {
  const d = new Date(iso);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}
exports.formatCent = formatCent;
exports.formatDateTime = formatDateTime;
exports.formatMoney = formatMoney;
exports.formatNetCent = formatNetCent;
exports.formatSignedMoney = formatSignedMoney;
