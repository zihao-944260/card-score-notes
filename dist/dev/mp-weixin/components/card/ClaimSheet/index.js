"use strict";
const common_vendor = require("../../../common/vendor.js");
const api_card = require("../../../api/card.js");
const utils_clientToken = require("../../../utils/clientToken.js");
if (!Math) {
  (BaseButton + BasePopup)();
}
const BasePopup = () => "../../base/BasePopup/index.js";
const BaseButton = () => "../../base/BaseButton/index.js";
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  props: {
    visible: { type: Boolean },
    targetMember: {},
    roomId: {},
    prefillAmountCent: {},
    prefillNote: {}
  },
  emits: ["close", "success"],
  setup(__props, { emit: __emit }) {
    const props = __props;
    const emit = __emit;
    const amount = common_vendor.ref("");
    const note = common_vendor.ref("");
    const submitting = common_vendor.ref(false);
    common_vendor.watch(
      () => props.visible,
      (v) => {
        if (!v)
          return;
        const yuan = (props.prefillAmountCent ?? 0) / 100;
        amount.value = props.prefillAmountCent && props.prefillAmountCent > 0 ? String(yuan) : "";
        note.value = props.prefillNote || "";
      }
    );
    const amountCent = common_vendor.computed(() => {
      const n = parseInt(amount.value, 10);
      if (isNaN(n) || n <= 0)
        return 0;
      return n * 100;
    });
    function onKeyTap(d) {
      if (d === "del") {
        amount.value = amount.value.slice(0, -1);
        return;
      }
      if (amount.value.length < 6) {
        amount.value += d;
      }
    }
    async function onSubmit() {
      if (amountCent.value <= 0 || !props.targetMember || !props.roomId || submitting.value)
        return;
      submitting.value = true;
      try {
        const clientToken = utils_clientToken.genClientToken();
        const res = await api_card.createClaim(props.roomId, {
          toOpenId: props.targetMember.openId,
          amountCent: amountCent.value,
          note: note.value || void 0,
          clientToken
        });
        emit("success", res.seq);
        emit("close");
      } catch {
      } finally {
        submitting.value = false;
      }
    }
    function clearAmount() {
      amount.value = "";
      note.value = "";
    }
    return (_ctx, _cache) => {
      var _a;
      return {
        a: common_vendor.t(((_a = props.targetMember) == null ? void 0 : _a.nickName) || ""),
        b: common_vendor.t(amount.value || "0"),
        c: common_vendor.f(["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"], (k, k0, i0) => {
          return {
            a: common_vendor.t(k === "del" ? "⌫" : k),
            b: common_vendor.n({
              "claim-sheet__key-text--del": k === "del"
            }),
            c: k,
            d: common_vendor.o(($event) => onKeyTap(k), k)
          };
        }),
        d: note.value,
        e: common_vendor.o(($event) => note.value = $event.detail.value, "ec"),
        f: common_vendor.o(clearAmount, "28"),
        g: common_vendor.p({
          variant: "secondary"
        }),
        h: common_vendor.t(submitting.value ? "提交中…" : "确认支付"),
        i: common_vendor.o(onSubmit, "f7"),
        j: common_vendor.p({
          disabled: amountCent.value <= 0 || submitting.value
        }),
        k: common_vendor.o(($event) => emit("close"), "0a"),
        l: common_vendor.p({
          visible: props.visible,
          position: "bottom"
        })
      };
    };
  }
});
const Component = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-e39eb53d"]]);
wx.createComponent(Component);
