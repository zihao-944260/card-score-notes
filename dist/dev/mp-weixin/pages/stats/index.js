"use strict";
const common_vendor = require("../../common/vendor.js");
const stores_tabbar = require("../../stores/tabbar.js");
const composables_useThemeVars = require("../../composables/useThemeVars.js");
const composables_useSafeInset = require("../../composables/useSafeInset.js");
const composables_useAuth = require("../../composables/useAuth.js");
const stores_card = require("../../stores/card.js");
const api_card = require("../../api/card.js");
const utils_format = require("../../utils/format.js");
const composables_useDeviceTilt = require("../../composables/useDeviceTilt.js");
if (!Math) {
  (BaseNavbar + BaseTabBar)();
}
const BaseTabBar = () => "../../components/base/BaseTabBar/index.js";
const BaseNavbar = () => "../../components/base/BaseNavbar/index.js";
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  setup(__props) {
    const { vars } = composables_useThemeVars.useThemeVars();
    const { topInset, bottomInset } = composables_useSafeInset.useSafeInset();
    const {
      cardTransform,
      parallaxFar,
      parallaxNear,
      start: startTilt,
      stop: stopTilt
    } = composables_useDeviceTilt.useDeviceTilt();
    const rootStyle = common_vendor.computed(
      () => `${vars.value}; padding-top: calc(${topInset.value} + 44px); padding-bottom: ${bottomInset.value};`
    );
    const tabbar = stores_tabbar.useTabBarStore();
    const card = stores_card.useCardStore();
    const loading = common_vendor.ref(false);
    const winRate = common_vendor.ref("0%");
    const totalRounds = common_vendor.ref(0);
    const totalNetLabel = common_vendor.ref("¥0");
    const rooms = common_vendor.ref([]);
    async function load() {
      if (!await composables_useAuth.ensureAuth())
        return;
      loading.value = true;
      try {
        const s = await api_card.getMyStats();
        card.myStats = s;
        totalRounds.value = s.totalRounds;
        winRate.value = `${Math.round(s.winRate * 100)}%`;
        totalNetLabel.value = utils_format.formatSignedMoney(s.totalNetCent);
        rooms.value = s.rooms;
      } catch {
      } finally {
        loading.value = false;
      }
    }
    function openDetail(roomId) {
      common_vendor.index.navigateTo({ url: `/pages/stats/detail/index?roomId=${roomId}` });
    }
    common_vendor.onShow(() => {
      tabbar.go("stats");
      load();
      startTilt();
    });
    common_vendor.onHide(() => {
      stopTilt();
    });
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: common_vendor.p({
          title: "战绩"
        }),
        b: common_vendor.s(common_vendor.unref(parallaxFar)),
        c: common_vendor.s(common_vendor.unref(parallaxNear)),
        d: common_vendor.t(totalRounds.value),
        e: common_vendor.t(winRate.value),
        f: common_vendor.t(totalNetLabel.value),
        g: common_vendor.s(common_vendor.unref(cardTransform)),
        h: rooms.value.length
      }, rooms.value.length ? {} : {}, {
        i: rooms.value.length === 0 && !loading.value
      }, rooms.value.length === 0 && !loading.value ? {} : {}, {
        j: common_vendor.f(rooms.value, (r, i, i0) => {
          return {
            a: common_vendor.t(i + 1),
            b: common_vendor.t(r.title || r.roomId),
            c: common_vendor.t(r.round),
            d: common_vendor.t(r.memberCount),
            e: common_vendor.t(common_vendor.unref(utils_format.formatSignedMoney)(r.myNetCent)),
            f: common_vendor.n(r.myNetCent > 0 ? "room-cell__net--up" : r.myNetCent < 0 ? "room-cell__net--down" : ""),
            g: `${r.roomId}:${r.round}`,
            h: common_vendor.n(i === 0 ? "room-cell--a" : i === 1 ? "room-cell--b" : i === 2 ? "room-cell--c" : ""),
            i: common_vendor.o(($event) => openDetail(r.roomId), `${r.roomId}:${r.round}`)
          };
        }),
        k: common_vendor.p({
          active: "stats"
        }),
        l: common_vendor.s(rootStyle.value)
      });
    };
  }
});
const MiniProgramPage = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-774cec60"]]);
wx.createPage(MiniProgramPage);
