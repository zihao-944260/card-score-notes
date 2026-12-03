"use strict";
const common_vendor = require("../../common/vendor.js");
const composables_useThemeVars = require("../../composables/useThemeVars.js");
const composables_useSafeInset = require("../../composables/useSafeInset.js");
const composables_useRoomSocket = require("../../composables/useRoomSocket.js");
const composables_useAuth = require("../../composables/useAuth.js");
const stores_card = require("../../stores/card.js");
const api_card = require("../../api/card.js");
const utils_format = require("../../utils/format.js");
if (!Math) {
  SettlePlan();
}
const SettlePlan = () => "../../components/card/SettlePlan/index.js";
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  setup(__props) {
    const { vars } = composables_useThemeVars.useThemeVars();
    const { topInset } = composables_useSafeInset.useSafeInset();
    const rootStyle = common_vendor.computed(() => `${vars.value}; padding-top: ${topInset.value};`);
    const card = stores_card.useCardStore();
    const roomId = common_vendor.ref("");
    const members = common_vendor.ref([]);
    const balances = common_vendor.ref([]);
    const isOwner = common_vendor.ref(false);
    const loading = common_vendor.ref(false);
    const settling = common_vendor.ref(false);
    const result = common_vendor.ref(null);
    const roomSocket = composables_useRoomSocket.useRoomSocket(roomId, { autoConnect: false });
    const showPlan = common_vendor.computed(() => result.value ?? (card.settlement && card.settlement.roomId === roomId.value ? card.settlement : null));
    async function loadState() {
      if (!roomId.value)
        return;
      loading.value = true;
      try {
        const s = await api_card.getRoomState(roomId.value);
        members.value = s.members;
        balances.value = s.balances;
        card.currentRoom = s;
        card.lastKnownVersion = s.stateVersion;
        isOwner.value = s.ownerOpenId === card.authOpenId;
      } catch {
      } finally {
        loading.value = false;
      }
    }
    async function doSettle(paidMarks) {
      if (!roomId.value || settling.value)
        return;
      settling.value = true;
      try {
        const res = await api_card.settle(roomId.value, { paidMarks });
        result.value = res;
        card.settlement = {
          settlementId: res.settlementId,
          roomId: roomId.value,
          round: res.round,
          balances: res.balances,
          plan: res.plan,
          matrix: res.matrix,
          claimCount: 0,
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        await loadState();
      } catch {
      } finally {
        settling.value = false;
      }
    }
    function onPaidChange(marks) {
      doSettle(marks);
    }
    common_vendor.onLoad(async (query) => {
      const id = (query == null ? void 0 : query.roomId) ?? (query == null ? void 0 : query.id) ?? "";
      if (!id)
        return;
      roomId.value = id;
      await composables_useAuth.ensureAuth();
      await loadState();
      roomSocket.connect();
    });
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: balances.value.length === 0 && loading.value
      }, balances.value.length === 0 && loading.value ? {} : {}, {
        b: common_vendor.f(balances.value, (b, k0, i0) => {
          var _a;
          return {
            a: common_vendor.t(((_a = members.value.find((m) => m.openId === b.openId)) == null ? void 0 : _a.nickName) || "未知"),
            b: common_vendor.t(common_vendor.unref(utils_format.formatNetCent)(b.netCent)),
            c: common_vendor.n(b.netCent > 0 ? "settle-balance__net--up" : b.netCent < 0 ? "settle-balance__net--down" : ""),
            d: b.openId
          };
        }),
        c: showPlan.value
      }, showPlan.value ? {
        d: common_vendor.o(onPaidChange, "26"),
        e: common_vendor.p({
          plan: showPlan.value.plan,
          matrix: showPlan.value.matrix,
          members: members.value
        }),
        f: common_vendor.t(showPlan.value.round)
      } : {}, {
        g: !showPlan.value
      }, !showPlan.value ? common_vendor.e({
        h: isOwner.value
      }, isOwner.value ? {
        i: common_vendor.t(settling.value ? "结算中…" : "确认结算本局"),
        j: common_vendor.o(($event) => doSettle(), "8f")
      } : {}) : {}, {
        k: common_vendor.s(rootStyle.value)
      });
    };
  }
});
const MiniProgramPage = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-53629e69"]]);
wx.createPage(MiniProgramPage);
