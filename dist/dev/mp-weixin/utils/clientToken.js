"use strict";
function genClientToken() {
  return `ct_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
exports.genClientToken = genClientToken;
