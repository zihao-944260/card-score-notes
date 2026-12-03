"use strict";
const common_vendor = require("../../../common/vendor.js");
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  props: {
    members: {},
    myOpenId: {}
  },
  emits: ["select"],
  setup(__props, { emit: __emit }) {
    const props = __props;
    const emit = __emit;
    function onTap(member) {
      if (member.openId === props.myOpenId)
        return;
      emit("select", member);
    }
    return (_ctx, _cache) => {
      return {
        a: common_vendor.f(props.members, (m, k0, i0) => {
          return common_vendor.e({
            a: m.avatarUrl
          }, m.avatarUrl ? {
            b: m.avatarUrl
          } : {
            c: common_vendor.t(m.nickName ? m.nickName[0] : "?")
          }, {
            d: m.role === "owner"
          }, m.role === "owner" ? {} : {}, {
            e: common_vendor.n({
              "member-ring__avatar--owner": m.role === "owner"
            }),
            f: common_vendor.t(m.nickName || "未知"),
            g: m.openId,
            h: common_vendor.n({
              "member-ring__item--self": m.openId === props.myOpenId
            }),
            i: common_vendor.o(($event) => onTap(m), m.openId)
          });
        })
      };
    };
  }
});
const Component = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-36436594"]]);
wx.createComponent(Component);
