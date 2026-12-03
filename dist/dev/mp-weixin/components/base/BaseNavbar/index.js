"use strict";
const common_vendor = require("../../../common/vendor.js");
const NAV_BODY_PX = 44;
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  props: {
    title: {},
    showBack: { type: Boolean, default: false }
  },
  setup(__props) {
    const statusBar = common_vendor.ref(0);
    const statusStyle = common_vendor.computed(() => `height: ${statusBar.value}px`);
    const totalStyle = common_vendor.computed(() => `height: calc(${statusBar.value}px + ${NAV_BODY_PX}px)`);
    common_vendor.onMounted(() => {
      const info = common_vendor.index.getSystemInfoSync();
      statusBar.value = info.statusBarHeight || 0;
    });
    function onBack() {
      const pages = getCurrentPages();
      if (pages.length > 1)
        common_vendor.index.navigateBack({ delta: 1 });
    }
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: common_vendor.s(statusStyle.value),
        b: _ctx.showBack
      }, _ctx.showBack ? {
        c: common_vendor.o(onBack, "80")
      } : {}, {
        d: common_vendor.t(_ctx.title),
        e: common_vendor.s(totalStyle.value)
      });
    };
  }
});
const Component = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-3bef3fed"]]);
wx.createComponent(Component);
