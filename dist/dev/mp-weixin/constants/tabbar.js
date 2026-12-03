"use strict";
const TABBAR_ITEMS = [
  {
    key: "home",
    text: "首页",
    url: "/pages/home/index",
    icon: "/static/tabbar/home.png",
    activeIcon: "/static/tabbar/home-active.png"
  },
  {
    key: "stats",
    text: "战绩",
    url: "/pages/stats/index",
    icon: "/static/tabbar/stats.png",
    activeIcon: "/static/tabbar/stats-active.png"
  },
  {
    key: "mine",
    text: "我的",
    url: "/pages/mine/index",
    icon: "/static/tabbar/user.png",
    activeIcon: "/static/tabbar/user-active.png"
  }
];
const TABBAR_SLOT_WIDTH = 100 / TABBAR_ITEMS.length;
function tabIndexOf(key) {
  const i = TABBAR_ITEMS.findIndex((item) => item.key === key);
  return i < 0 ? 0 : i;
}
exports.TABBAR_ITEMS = TABBAR_ITEMS;
exports.TABBAR_SLOT_WIDTH = TABBAR_SLOT_WIDTH;
exports.tabIndexOf = tabIndexOf;
