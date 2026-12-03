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
  (MemberRing + BalanceBoard + ClaimSheet + BaseToast)();
}
const MemberRing = () => "../../components/card/MemberRing/index.js";
const ClaimSheet = () => "../../components/card/ClaimSheet/index.js";
const BalanceBoard = () => "../../components/card/BalanceBoard/index.js";
const BaseToast = () => "../../components/base/BaseToast/index.js";
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  setup(__props) {
    const { vars } = composables_useThemeVars.useThemeVars();
    const { topInset } = composables_useSafeInset.useSafeInset();
    const rootStyle = common_vendor.computed(() => `${vars.value}; padding-top: ${topInset.value};`);
    const card = stores_card.useCardStore();
    const roomId = common_vendor.ref("");
    const claims = common_vendor.ref([]);
    const claimsLoading = common_vendor.ref(false);
    const claimSheetVisible = common_vendor.ref(false);
    const targetMember = common_vendor.ref(null);
    const reverseAmountCent = common_vendor.ref(0);
    const reverseNote = common_vendor.ref("");
    const roomSocket = composables_useRoomSocket.useRoomSocket(roomId, { autoConnect: false });
    const room = common_vendor.computed(() => card.currentRoom);
    const myOpenId = common_vendor.computed(() => card.authOpenId);
    const isOwner = common_vendor.computed(() => !!room.value && room.value.ownerOpenId === myOpenId.value);
    const members = common_vendor.computed(() => {
      var _a;
      return ((_a = room.value) == null ? void 0 : _a.members) ?? [];
    });
    const balances = common_vendor.computed(() => {
      var _a;
      return ((_a = room.value) == null ? void 0 : _a.balances) ?? [];
    });
    const claimLines = common_vendor.computed(
      () => claims.value.map((c) => {
        var _a, _b;
        const fromName = ((_a = members.value.find((m) => m.openId === c.fromOpenId)) == null ? void 0 : _a.nickName) || "我";
        const toName = ((_b = members.value.find((m) => m.openId === c.toOpenId)) == null ? void 0 : _b.nickName) || "?";
        const dir = c.fromOpenId === myOpenId.value ? "out" : c.toOpenId === myOpenId.value ? "in" : "other";
        return { ...c, fromName, toName, dir };
      }).reverse()
    );
    async function loadClaims() {
      if (!roomId.value)
        return;
      claimsLoading.value = true;
      try {
        const res = await api_card.listClaims(roomId.value, 1, 50);
        claims.value = res.items;
      } catch {
      } finally {
        claimsLoading.value = false;
      }
    }
    async function initRoom() {
      await composables_useAuth.ensureAuth();
      await api_card.getRoomState(roomId.value).then((s) => {
        card.currentRoom = s;
        card.lastKnownVersion = s.stateVersion;
      }).catch(() => {
      });
      roomSocket.connect();
      await loadClaims();
    }
    function onMemberSelect(m) {
      targetMember.value = m;
      reverseAmountCent.value = 0;
      reverseNote.value = "";
      claimSheetVisible.value = true;
    }
    function onClaimSuccess() {
      claimSheetVisible.value = false;
      targetMember.value = null;
      reverseAmountCent.value = 0;
      reverseNote.value = "";
      loadClaims();
      roomSocket.syncState();
    }
    function onSettle() {
      if (!isOwner.value || !roomId.value)
        return;
      common_vendor.index.navigateTo({ url: `/pages/settle/index?roomId=${roomId.value}` });
    }
    function onReversal(c) {
      if (c.dir !== "in")
        return;
      const payer = members.value.find((m) => m.openId === c.fromOpenId);
      if (!payer)
        return;
      targetMember.value = { openId: c.fromOpenId, nickName: c.fromName };
      reverseAmountCent.value = c.amountCent;
      reverseNote.value = `反向流水（抵消第 ${c.seq} 笔 ${c.fromName}→${c.toName}）`;
      claimSheetVisible.value = true;
    }
    common_vendor.onLoad((query) => {
      const id = (query == null ? void 0 : query.roomId) ?? (query == null ? void 0 : query.id) ?? "";
      if (id) {
        roomId.value = id;
        initRoom();
      }
    });
    common_vendor.onUnload(() => {
      roomSocket.dispose();
    });
    return (_ctx, _cache) => {
      var _a, _b;
      return common_vendor.e({
        a: common_vendor.t(((_a = room.value) == null ? void 0 : _a.title) || "房间"),
        b: room.value
      }, room.value ? {
        c: common_vendor.t(room.value.code)
      } : {}, {
        d: common_vendor.t(((_b = room.value) == null ? void 0 : _b.round) ?? 1),
        e: common_vendor.t(common_vendor.unref(roomSocket).connected.value ? "在线" : "连接中"),
        f: common_vendor.n(`room-page__conn--${common_vendor.unref(roomSocket).connected.value ? "on" : "off"}`),
        g: members.value.length
      }, members.value.length ? {
        h: common_vendor.o(onMemberSelect, "33"),
        i: common_vendor.p({
          members: members.value,
          ["my-open-id"]: myOpenId.value
        })
      } : {}, {
        j: common_vendor.p({
          members: members.value,
          balances: balances.value
        }),
        k: claimLines.value.length === 0 && !claimsLoading.value
      }, claimLines.value.length === 0 && !claimsLoading.value ? {} : {}, {
        l: common_vendor.f(claimLines.value, (c, k0, i0) => {
          return common_vendor.e({
            a: common_vendor.t(c.fromName),
            b: common_vendor.t(c.toName),
            c: common_vendor.t(common_vendor.unref(utils_format.formatDateTime)(c.createdAt)),
            d: common_vendor.t(c.dir === "in" ? "+" : c.dir === "out" ? "-" : ""),
            e: common_vendor.t(common_vendor.unref(utils_format.formatCent)(c.amountCent)),
            f: common_vendor.n(`claim-item__amount--${c.dir}`),
            g: c.dir === "in" && c.status === "active"
          }, c.dir === "in" && c.status === "active" ? {
            h: common_vendor.o(($event) => onReversal(c), c.id)
          } : {}, {
            i: c.id
          });
        }),
        m: isOwner.value
      }, isOwner.value ? {
        n: common_vendor.o(onSettle, "4b")
      } : {}, {
        o: common_vendor.o(($event) => claimSheetVisible.value = false, "b9"),
        p: common_vendor.o(onClaimSuccess, "b5"),
        q: common_vendor.p({
          visible: claimSheetVisible.value,
          ["target-member"]: targetMember.value,
          ["room-id"]: roomId.value,
          ["prefill-amount-cent"]: reverseAmountCent.value,
          ["prefill-note"]: reverseNote.value
        }),
        r: common_vendor.p({
          visible: !!common_vendor.unref(card).activeTransferToast,
          message: common_vendor.unref(card).activeTransferToast ? `收到 ${common_vendor.unref(card).activeTransferToast.fromName} 转送 ¥${common_vendor.unref(utils_format.formatCent)(common_vendor.unref(card).activeTransferToast.amountCent)}` : ""
        }),
        s: common_vendor.s(rootStyle.value)
      });
    };
  }
});
const MiniProgramPage = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-6ec0a429"]]);
wx.createPage(MiniProgramPage);
