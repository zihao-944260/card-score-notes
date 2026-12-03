"use strict";
const common_vendor = require("../../common/vendor.js");
const composables_useThemeVars = require("../../composables/useThemeVars.js");
const composables_useSafeInset = require("../../composables/useSafeInset.js");
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  setup(__props) {
    const { vars } = composables_useThemeVars.useThemeVars();
    const { topInset } = composables_useSafeInset.useSafeInset();
    const rootStyle = common_vendor.computed(() => `${vars.value}; padding-top: ${topInset.value};`);
    return (_ctx, _cache) => {
      return {
        a: common_vendor.s(rootStyle.value)
      };
    };
  }
});
const MiniProgramPage = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-99526857"]]);
wx.createPage(MiniProgramPage);
