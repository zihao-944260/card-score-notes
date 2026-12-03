"use strict";
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const common_vendor = require("./common/vendor.js");
const composables_useAuth = require("./composables/useAuth.js");
if (!Math) {
  "./pages/home/index.js";
  "./pages/stats/index.js";
  "./pages/mine/index.js";
  "./pages/room/index.js";
  "./pages/settle/index.js";
  "./pages/scan/index.js";
  "./pages/stats/detail/index.js";
}
const _sfc_main = /* @__PURE__ */ common_vendor.defineComponent({
  __name: "App",
  setup(__props) {
    common_vendor.onLaunch(() => {
      composables_useAuth.ensureAuth().catch(() => {
      });
    });
    return () => {
    };
  }
});
function createApp() {
  const app = common_vendor.createSSRApp(_sfc_main);
  app.use(common_vendor.createPinia());
  return { app };
}
createApp().app.mount("#app");
exports.createApp = createApp;
