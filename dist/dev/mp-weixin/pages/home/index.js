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
    const codeInput = common_vendor.ref("");
    const busy = common_vendor.ref(false);
    const myRooms = common_vendor.ref([]);
    const settingsVisible = common_vendor.ref(false);
    async function goRoom(roomId) {
      common_vendor.index.navigateTo({ url: `/pages/room/index?roomId=${roomId}` });
    }
    async function onCreateRoom() {
      if (busy.value)
        return;
      if (!await composables_useAuth.ensureAuth())
        return;
      busy.value = true;
      try {
        const res = await api_card.createRoom({ title: "打牌局" });
        await api_card.joinRoom({ roomId: res.roomId });
        await goRoom(res.roomId);
      } catch {
      } finally {
        busy.value = false;
      }
    }
    async function onJoinByCode() {
      const code = codeInput.value.trim();
      if (code.length !== 4) {
        common_vendor.index.showToast({ title: "请输入 4 位房号", icon: "none" });
        return;
      }
      if (busy.value)
        return;
      if (!await composables_useAuth.ensureAuth())
        return;
      busy.value = true;
      try {
        const res = await api_card.joinRoom({ code });
        await goRoom(res.roomId);
      } catch {
      } finally {
        busy.value = false;
      }
    }
    function onScan() {
      if (!card.getToken()) {
        composables_useAuth.ensureAuth();
      }
      common_vendor.index.scanCode({
        onlyFromCamera: false,
        scanType: ["qrCode", "barCode"],
        success: async (res) => {
          try {
            const raw = res.result || "";
            const m = raw.match(/roomId=([A-Za-z0-9]+)/);
            const rid = m ? m[1] : raw.trim();
            const r = await api_card.joinRoom({ roomId: rid });
            await goRoom(r.roomId);
          } catch {
          }
        }
      });
    }
    function handleShareEntry(query) {
      const inv = query == null ? void 0 : query.invCode;
      if (inv) {
        api_card.joinRoom({ invCode: inv }).then((r) => goRoom(r.roomId)).catch(() => {
        });
      }
    }
    async function loadMyRooms() {
      if (!await composables_useAuth.ensureAuth())
        return;
      try {
        myRooms.value = await api_card.getMyRooms();
      } catch {
      }
    }
    function openSettings() {
      settingsVisible.value = true;
    }
    common_vendor.onLoad((query) => {
      handleShareEntry(query);
    });
    common_vendor.onShow(async () => {
      tabbar.go("home");
      loadMyRooms();
    });
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: common_vendor.p({
          title: "打牌记账"
        }),
        b: common_vendor.t(busy.value ? "创建中…" : "开房间"),
        c: common_vendor.o(onCreateRoom, "ba"),
        d: codeInput.value,
        e: common_vendor.o(($event) => codeInput.value = $event.detail.value, "83"),
        f: common_vendor.o(onJoinByCode, "d5"),
        g: common_vendor.o(onScan, "39"),
        h: myRooms.value.length === 0
      }, myRooms.value.length === 0 ? {} : {}, {
        i: common_vendor.f(myRooms.value, (r, k0, i0) => {
          return {
            a: common_vendor.t(r.title),
            b: common_vendor.t(r.code),
            c: common_vendor.t(r.round),
            d: common_vendor.t(r.status === "active" ? "进行中" : "已归档"),
            e: common_vendor.n(r.status === "active" ? "on" : "off"),
            f: r.roomId,
            g: common_vendor.o(($event) => goRoom(r.roomId), r.roomId)
          };
        }),
        j: common_vendor.o(openSettings, "43"),
        k: common_vendor.o(($event) => settingsVisible.value = false, "43"),
        l: common_vendor.p({
          visible: settingsVisible.value
        }),
        m: common_vendor.p({
          active: "home"
        }),
        n: common_vendor.s(rootStyle.value)
      });
    };
  }
});
const MiniProgramPage = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-2c5296db"]]);
wx.createPage(MiniProgramPage);
