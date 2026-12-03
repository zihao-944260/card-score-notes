"use strict";
const common_vendor = require("../common/vendor.js");
function useSafeInset() {
  const info = common_vendor.index.getSystemInfoSync();
  const statusBar = common_vendor.ref(info.statusBarHeight || 0);
  const safeBottom = common_vendor.ref(
    info.safeArea && info.screenHeight ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0
  );
  const topInset = common_vendor.computed(() => `${statusBar.value}px`);
  const bottomInset = common_vendor.computed(() => `${safeBottom.value}px`);
  return { statusBar, safeBottom, topInset, bottomInset };
}
exports.useSafeInset = useSafeInset;
