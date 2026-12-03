"use strict";
const common_vendor = require("../common/vendor.js");
const constants_tabbar = require("../constants/tabbar.js");
const useTabBarStore = common_vendor.defineStore("tabbar", () => {
  const active = common_vendor.ref("home");
  const prev = common_vendor.ref("home");
  const switchSeq = common_vendor.ref(0);
  const activeIndex = common_vendor.computed(() => constants_tabbar.tabIndexOf(active.value));
  const prevIndex = common_vendor.computed(() => constants_tabbar.tabIndexOf(prev.value));
  function go(key) {
    if (key === active.value)
      return;
    prev.value = active.value;
    active.value = key;
    switchSeq.value += 1;
  }
  return { active, prev, activeIndex, prevIndex, switchSeq, go };
});
exports.useTabBarStore = useTabBarStore;
