"use strict";
const common_vendor = require("../common/vendor.js");
const api_card = require("../api/card.js");
const stores_card = require("../stores/card.js");
const utils_logger = require("../utils/logger.js");
let _authPromise = null;
function getCode() {
  return new Promise((resolve, reject) => {
    common_vendor.index.login({
      provider: "weixin",
      success: (res) => {
        if (res.code)
          resolve(res.code);
        else
          reject(new Error("uni.login 未返回 code"));
      },
      fail: (err) => reject(new Error(err.errMsg || "uni.login 失败"))
    });
  });
}
async function ensureAuth() {
  const card = stores_card.useCardStore();
  if (card.getToken())
    return true;
  if (_authPromise) {
    await _authPromise;
    return !!card.getToken();
  }
  _authPromise = (async () => {
    try {
      const code = await getCode();
      const res = await api_card.login({ code });
      card.setToken(res.token);
      card.authOpenId = res.openId;
      common_vendor.index.setStorageSync("card_openid", res.openId);
      utils_logger.logger.info("useAuth", "登录成功");
    } finally {
      _authPromise = null;
    }
  })();
  await _authPromise;
  return !!card.getToken();
}
exports.ensureAuth = ensureAuth;
