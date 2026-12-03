"use strict";
const common_vendor = require("../../../common/vendor.js");
const composables_useThemeVars = require("../../../composables/useThemeVars.js");
const composables_useSafeInset = require("../../../composables/useSafeInset.js");
const composables_useAuth = require("../../../composables/useAuth.js");
const stores_card = require("../../../stores/card.js");
const api_card = require("../../../api/card.js");
const utils_format = require("../../../utils/format.js");
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  setup(__props) {
    const { vars } = composables_useThemeVars.useThemeVars();
    const { topInset } = composables_useSafeInset.useSafeInset();
    const rootStyle = common_vendor.computed(() => `${vars.value}; padding-top: ${topInset.value};`);
    const card = stores_card.useCardStore();
    const roomId = common_vendor.ref("");
    const members = common_vendor.ref([]);
    const settlements = common_vendor.ref([]);
    const loading = common_vendor.ref(false);
    const nameMap = common_vendor.computed(() => {
      const m = /* @__PURE__ */ new Map();
      for (const mem of members.value)
        m.set(mem.openId, mem.nickName || "未知");
      return m;
    });
    function nameOf(id) {
      return nameMap.value.get(id) || id.slice(0, 6);
    }
    async function load() {
      if (!await composables_useAuth.ensureAuth())
        return;
      loading.value = true;
      try {
        const [state, sets] = await Promise.all([
          api_card.getRoomState(roomId.value).catch(() => null),
          api_card.listSettlements(roomId.value).catch(() => [])
        ]);
        members.value = (state == null ? void 0 : state.members) ?? [];
        card.currentRoom = state ? state : card.currentRoom;
        settlements.value = sets;
      } finally {
        loading.value = false;
      }
    }
    common_vendor.onLoad(async (query) => {
      const id = (query == null ? void 0 : query.roomId) ?? (query == null ? void 0 : query.id) ?? "";
      if (id) {
        roomId.value = id;
        common_vendor.index.setNavigationBarTitle({ title: "局明细" });
        await load();
      }
    });
    return (_ctx, _cache) => {
      return common_vendor.e({
        a: common_vendor.t(settlements.value.length),
        b: loading.value
      }, loading.value ? {} : settlements.value.length === 0 ? {} : {}, {
        c: settlements.value.length === 0,
        d: common_vendor.f(settlements.value, (s, k0, i0) => {
          return common_vendor.e({
            a: common_vendor.t(s.round),
            b: common_vendor.t(common_vendor.unref(utils_format.formatDateTime)(s.createdAt)),
            c: common_vendor.f(s.balances, (b, k1, i1) => {
              return {
                a: common_vendor.t(nameOf(b.openId)),
                b: common_vendor.t(common_vendor.unref(utils_format.formatSignedMoney)(b.netCent)),
                c: common_vendor.n(b.netCent > 0 ? "round-card__net--up" : b.netCent < 0 ? "round-card__net--down" : ""),
                d: b.openId
              };
            }),
            d: common_vendor.t(s.plan.length),
            e: s.plan.length === 0
          }, s.plan.length === 0 ? {} : {}, {
            f: common_vendor.f(s.plan, (t, i, i1) => {
              return {
                a: common_vendor.t(nameOf(t.from)),
                b: common_vendor.t(nameOf(t.to)),
                c: common_vendor.t(common_vendor.unref(utils_format.formatSignedMoney)(t.amountCent)),
                d: i
              };
            }),
            g: s.settlementId
          });
        }),
        e: common_vendor.s(rootStyle.value)
      });
    };
  }
});
const MiniProgramPage = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-3664bec8"]]);
wx.createPage(MiniProgramPage);
