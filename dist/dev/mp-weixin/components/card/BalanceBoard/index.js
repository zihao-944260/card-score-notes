"use strict";
const common_vendor = require("../../../common/vendor.js");
const utils_format = require("../../../utils/format.js");
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  props: {
    members: {},
    balances: {}
  },
  setup(__props) {
    const props = __props;
    const nameMap = common_vendor.computed(() => {
      const m = /* @__PURE__ */ new Map();
      for (const mem of props.members)
        m.set(mem.openId, mem.nickName || "未知");
      return m;
    });
    const rows = common_vendor.computed(() => {
      return props.balances.map((b) => ({ ...b, name: nameMap.value.get(b.openId) || b.openId.slice(0, 6) })).sort((a, b) => {
        const diff = Math.abs(b.netCent) - Math.abs(a.netCent);
        if (diff !== 0)
          return diff;
        return a.openId < b.openId ? -1 : a.openId > b.openId ? 1 : 0;
      });
    });
    function netClass(netCent) {
      if (netCent > 0)
        return "balance-board__net--up";
      if (netCent < 0)
        return "balance-board__net--down";
      return "balance-board__net--flat";
    }
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: common_vendor.f(rows.value, (r, k0, i0) => {
          return {
            a: common_vendor.t(r.name),
            b: common_vendor.t(common_vendor.unref(utils_format.formatNetCent)(r.netCent)),
            c: common_vendor.n(netClass(r.netCent)),
            d: r.openId
          };
        }),
        b: rows.value.length === 0
      }, rows.value.length === 0 ? {} : {});
    };
  }
});
const Component = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-4b59d1d8"]]);
wx.createComponent(Component);
