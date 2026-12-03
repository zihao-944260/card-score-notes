"use strict";
const common_vendor = require("../../../common/vendor.js");
const utils_format = require("../../../utils/format.js");
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  props: {
    plan: {},
    matrix: {},
    members: {}
  },
  emits: ["paid-change"],
  setup(__props, { emit: __emit }) {
    const props = __props;
    const emit = __emit;
    const paidSet = common_vendor.ref(/* @__PURE__ */ new Set());
    const nameMap = common_vendor.computed(() => {
      const m = /* @__PURE__ */ new Map();
      for (const mem of props.members)
        m.set(mem.openId, mem.nickName || "未知");
      return m;
    });
    function keyOf(t) {
      return `${t.from}→${t.to}:${t.amountCent}`;
    }
    function nameOf(id) {
      return nameMap.value.get(id) || id.slice(0, 6);
    }
    const matrixRows = common_vendor.computed(() => props.matrix.filter((c) => c.netCent !== 0));
    function togglePaid(t) {
      const k = keyOf(t);
      if (paidSet.value.has(k))
        paidSet.value.delete(k);
      else
        paidSet.value.add(k);
    }
    function markAll() {
      for (const t of props.plan)
        paidSet.value.add(keyOf(t));
    }
    function emitPaid() {
      const marks = props.plan.filter((t) => paidSet.value.has(keyOf(t)));
      emit("paid-change", marks);
    }
    function allPaid() {
      return props.plan.every((t) => paidSet.value.has(keyOf(t)));
    }
    function isPaid(t) {
      return paidSet.value.has(keyOf(t));
    }
    function cellLabel(c) {
      return nameOf(c.from) + " 付给 " + nameOf(c.to);
    }
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: common_vendor.t(_ctx.plan.length),
        b: _ctx.plan.length === 0
      }, _ctx.plan.length === 0 ? {} : {}, {
        c: common_vendor.f(_ctx.plan, (t, i, i0) => {
          return {
            a: common_vendor.t(nameOf(t.from)),
            b: common_vendor.t(nameOf(t.to)),
            c: common_vendor.t(common_vendor.unref(utils_format.formatMoney)(t.amountCent)),
            d: common_vendor.n({
              "settle-plan__check--on": isPaid(t)
            }),
            e: common_vendor.o(($event) => togglePaid(t), i),
            f: i
          };
        }),
        d: _ctx.plan.length > 0
      }, _ctx.plan.length > 0 ? {
        e: common_vendor.o(markAll, "7a"),
        f: common_vendor.t(allPaid() ? "已确认全部" : "确认"),
        g: common_vendor.o(emitPaid, "8d")
      } : {}, {
        h: matrixRows.value.length === 0
      }, matrixRows.value.length === 0 ? {} : {}, {
        i: common_vendor.f(matrixRows.value, (c, i, i0) => {
          return {
            a: common_vendor.t(cellLabel(c)),
            b: common_vendor.t(common_vendor.unref(utils_format.formatMoney)(c.netCent)),
            c: i
          };
        })
      });
    };
  }
});
const Component = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-285bd6a9"]]);
wx.createComponent(Component);
