"use strict";
const common_vendor = require("../../common/vendor.js");
const stores_tabbar = require("../../stores/tabbar.js");
const composables_useThemeVars = require("../../composables/useThemeVars.js");
const composables_useSafeInset = require("../../composables/useSafeInset.js");
const composables_useAuth = require("../../composables/useAuth.js");
const stores_card = require("../../stores/card.js");
const api_card = require("../../api/card.js");
if (!Math) {
  (BaseNavbar + RoomSettingsSheet + BaseTabBar)();
}
const RoomSettingsSheet = () => "../../components/card/RoomSettingsSheet/index.js";
const BaseTabBar = () => "../../components/base/BaseTabBar/index.js";
const BaseNavbar = () => "../../components/base/BaseNavbar/index.js";
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  setup(__props) {
    const { vars } = composables_useThemeVars.useThemeVars();
    const { topInset, bottomInset } = composables_useSafeInset.useSafeInset();
    const rootStyle = common_vendor.computed(
      () => `${vars.value}; padding-top: calc(${topInset.value} + 44px); padding-bottom: ${bottomInset.value};`
    );
    const tabbar = stores_tabbar.useTabBarStore();
    const card = stores_card.useCardStore();
    const settingsVisible = common_vendor.ref(false);
    const myRooms = common_vendor.ref([]);
    const maskedOpenId = common_vendor.computed(() => {
      const id = card.authOpenId;
      if (!id)
        return "未登录";
      return id.length > 8 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
    });
    async function loadRooms() {
      if (!await composables_useAuth.ensureAuth())
        return;
      try {
        myRooms.value = await api_card.getMyRooms();
      } catch {
      }
    }
    function openRoom(roomId) {
      common_vendor.index.navigateTo({ url: `/pages/room/index?roomId=${roomId}` });
    }
    common_vendor.onShow(async () => {
      tabbar.go("mine");
      card.clearUnreadTransfers();
      loadRooms();
    });
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: common_vendor.p({
          title: "我的"
        }),
        b: common_vendor.t(maskedOpenId.value),
        c: common_vendor.unref(card).unreadTransferCount > 0
      }, common_vendor.unref(card).unreadTransferCount > 0 ? {
        d: common_vendor.t(common_vendor.unref(card).unreadTransferCount)
      } : {}, {
        e: myRooms.value.length === 0
      }, myRooms.value.length === 0 ? {} : {}, {
        f: common_vendor.f(myRooms.value, (r, k0, i0) => {
          return {
            a: common_vendor.t(r.title),
            b: common_vendor.t(r.code),
            c: common_vendor.t(r.round),
            d: common_vendor.t(r.status === "active" ? "进行中" : "已归档"),
            e: common_vendor.n(r.status === "active" ? "on" : "off"),
            f: r.roomId,
            g: common_vendor.o(($event) => openRoom(r.roomId), r.roomId)
          };
        }),
        g: common_vendor.o(($event) => settingsVisible.value = true, "b8"),
        h: common_vendor.o(($event) => settingsVisible.value = false, "5e"),
        i: common_vendor.p({
          visible: settingsVisible.value
        }),
        j: common_vendor.p({
          active: "mine"
        }),
        k: common_vendor.s(rootStyle.value)
      });
    };
  }
});
const MiniProgramPage = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-9023ef44"]]);
wx.createPage(MiniProgramPage);
