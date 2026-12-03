"use strict";
const common_vendor = require("../common/vendor.js");
const DEFAULT_SETTINGS = {
  transferReminder: true,
  transferVoice: true,
  transferVibrate: true,
  tableVerifyVoice: false,
  keepScreenOn: false
};
const useCardStore = common_vendor.defineStore("card", () => {
  const currentRoom = common_vendor.ref(null);
  const claims = common_vendor.ref([]);
  const settlement = common_vendor.ref(null);
  const myStats = common_vendor.ref(null);
  const authOpenId = common_vendor.ref(common_vendor.index.getStorageSync("card_openid") || "");
  const authToken = common_vendor.ref("");
  const lastKnownVersion = common_vendor.ref(0);
  const unreadTransferCount = common_vendor.ref(0);
  const activeTransferToast = common_vendor.ref(null);
  const settings = common_vendor.ref(loadSettings());
  function loadSettings() {
    try {
      const stored = common_vendor.index.getStorageSync("card_settings");
      if (stored)
        return { ...DEFAULT_SETTINGS, ...JSON.parse(stored) };
    } catch {
    }
    return { ...DEFAULT_SETTINGS };
  }
  function saveSettings(s) {
    settings.value = s;
    common_vendor.index.setStorageSync("card_settings", JSON.stringify(s));
  }
  function updateSettings(patch) {
    saveSettings({ ...settings.value, ...patch });
  }
  function setToken(token) {
    authToken.value = token;
    common_vendor.index.setStorageSync("card_token", token);
  }
  function getToken() {
    if (!authToken.value) {
      authToken.value = common_vendor.index.getStorageSync("card_token") || "";
    }
    return authToken.value;
  }
  function updateBalances(balances) {
    if (currentRoom.value) {
      currentRoom.value.balances = balances;
    }
  }
  function clearUnreadTransfers() {
    unreadTransferCount.value = 0;
  }
  return {
    currentRoom,
    claims,
    settlement,
    myStats,
    authOpenId,
    settings,
    lastKnownVersion,
    unreadTransferCount,
    activeTransferToast,
    setToken,
    getToken,
    updateBalances,
    saveSettings,
    updateSettings,
    clearUnreadTransfers
  };
});
exports.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
exports.useCardStore = useCardStore;
