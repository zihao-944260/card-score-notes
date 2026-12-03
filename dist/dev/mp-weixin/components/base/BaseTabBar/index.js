"use strict";
const common_vendor = require("../../../common/vendor.js");
const constants_tabbar = require("../../../constants/tabbar.js");
const stores_tabbar = require("../../../stores/tabbar.js");
const SLIDE_START_MS = 32;
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "index",
  props: {
    active: {}
  },
  setup(__props) {
    const props = __props;
    const tabBar = stores_tabbar.useTabBarStore();
    tabBar.go(props.active);
    const activeKey = common_vendor.computed(() => tabBar.active);
    const targetIndex = common_vendor.computed(() => tabBar.activeIndex);
    const sliderIndex = common_vendor.ref(tabBar.prevIndex);
    const jellySeq = common_vendor.ref(0);
    const sliderStyle = common_vendor.computed(() => ({
      width: `${constants_tabbar.TABBAR_SLOT_WIDTH}%`,
      transform: `translateX(${sliderIndex.value * 100}%)`
    }));
    const jellyClass = common_vendor.computed(() => {
      if (jellySeq.value === 0)
        return ["base-tabbar__jelly"];
      return [
        "base-tabbar__jelly",
        jellySeq.value % 2 === 1 ? "base-tabbar__jelly--odd" : "base-tabbar__jelly--even"
      ];
    });
    function onSelect(key, url) {
      if (key === activeKey.value)
        return;
      tabBar.go(key);
      common_vendor.index.switchTab({ url });
    }
    common_vendor.watch(targetIndex, (to) => {
      jellySeq.value += 1;
      sliderIndex.value = to;
    });
    common_vendor.onMounted(() => {
      if (sliderIndex.value === targetIndex.value)
        return;
      jellySeq.value += 1;
      setTimeout(() => {
        sliderIndex.value = targetIndex.value;
      }, SLIDE_START_MS);
    });
    function labelClass(key) {
      const names = ["base-tabbar__label"];
      if (key === activeKey.value)
        names.push("base-tabbar__label--active");
      return names;
    }
    return (_ctx, _cache) => {
      return {
        a: common_vendor.n(jellyClass.value),
        b: common_vendor.s(sliderStyle.value),
        c: common_vendor.f(common_vendor.unref(constants_tabbar.TABBAR_ITEMS), (item, k0, i0) => {
          return {
            a: item.key === activeKey.value ? item.activeIcon : item.icon,
            b: common_vendor.t(item.text),
            c: common_vendor.n(labelClass(item.key)),
            d: item.key,
            e: common_vendor.o(($event) => onSelect(item.key, item.url), item.key)
          };
        })
      };
    };
  }
});
const Component = /* @__PURE__ */ common_vendor._export_sfc(_sfc_main, [["__scopeId", "data-v-d349f6b0"]]);
wx.createComponent(Component);
