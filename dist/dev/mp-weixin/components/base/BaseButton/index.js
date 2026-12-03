"use strict";
const common_vendor = require("../../../common/vendor.js");
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  props: {
    variant: { default: "primary" },
    disabled: { type: Boolean, default: false }
  },
  emits: ["tap"],
  setup(__props, { emit: __emit }) {
    const props = __props;
    const emit = __emit;
    function onTap() {
      if (props.disabled)
        return;
      emit("tap");
    }
    return (_ctx, _cache) => {
      return {
        a: common_vendor.n(`base-button--${_ctx.variant}`),
        b: common_vendor.n({
          "base-button--disabled": _ctx.disabled
        }),
        c: common_vendor.o(onTap, "3c")
      };
    };
  }
});
const Component = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-15636d9c"]]);
wx.createComponent(Component);
