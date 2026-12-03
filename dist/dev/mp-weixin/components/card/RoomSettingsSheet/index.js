"use strict";
const common_vendor = require("../../../common/vendor.js");
const stores_card = require("../../../stores/card.js");
if (!Math) {
  (BaseButton + BasePopup)();
}
const BasePopup = () => "../../base/BasePopup/index.js";
const BaseButton = () => "../../base/BaseButton/index.js";
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  props: {
    visible: { type: Boolean }
  },
  emits: ["close"],
  setup(__props, { emit: __emit }) {
    const props = __props;
    const emit = __emit;
    const card = stores_card.useCardStore();
    function switchVal(e) {
      var _a;
      return !!((_a = e.detail) == null ? void 0 : _a.value);
    }
    function onToggle(key, value) {
      card.updateSettings({ [key]: value });
    }
    function onToggleSub(key, value) {
      card.updateSettings({ [key]: value });
    }
    function onReset() {
      card.updateSettings({ ...stores_card.DEFAULT_SETTINGS });
    }
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: common_vendor.o(onReset, "6a"),
        b: common_vendor.unref(card).settings.transferReminder,
        c: common_vendor.o(($event) => onToggle("transferReminder", switchVal($event)), "1a"),
        d: common_vendor.unref(card).settings.transferReminder
      }, common_vendor.unref(card).settings.transferReminder ? {
        e: common_vendor.unref(card).settings.transferVoice,
        f: common_vendor.o(($event) => onToggleSub("transferVoice", switchVal($event)), "c0"),
        g: common_vendor.unref(card).settings.transferVibrate,
        h: common_vendor.o(($event) => onToggleSub("transferVibrate", switchVal($event)), "fc")
      } : {}, {
        i: common_vendor.unref(card).settings.tableVerifyVoice,
        j: common_vendor.o(($event) => onToggle("tableVerifyVoice", switchVal($event)), "b9"),
        k: common_vendor.unref(card).settings.keepScreenOn,
        l: common_vendor.o(($event) => onToggle("keepScreenOn", switchVal($event)), "95"),
        m: common_vendor.o(($event) => emit("close"), "9b"),
        n: common_vendor.o(($event) => emit("close"), "0a"),
        o: common_vendor.p({
          visible: props.visible,
          position: "bottom"
        })
      });
    };
  }
});
const Component = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-06bb30e3"]]);
wx.createComponent(Component);
