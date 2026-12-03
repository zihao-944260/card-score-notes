"use strict";
const common_vendor = require("../common/vendor.js");
const G = 9.8;
const BASE_X = 6;
const PERSPECTIVE_PX = 900;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const wxApi = typeof common_vendor.wx$1 !== "undefined" ? common_vendor.wx$1 : void 0;
function useDeviceTilt(maxDeg = 12, sensitivity = 0.8) {
  const rollDeg = common_vendor.ref(0);
  const pitchDeg = common_vendor.ref(0);
  const active = common_vendor.ref(false);
  const lastBeta = common_vendor.ref(null);
  const lastGamma = common_vendor.ref(null);
  const source = common_vendor.ref("none");
  let running = false;
  let mode = "none";
  let sRoll = 0;
  let sPitch = 0;
  let baseBeta = null;
  let baseGamma = null;
  let logged = false;
  let demoTimer = null;
  const DEMO_AMP_Y = 14;
  const DEMO_AMP_X = 9;
  function startDemo() {
    if (demoTimer !== null)
      return;
    source.value = "demo";
    const t0 = Date.now();
    demoTimer = setInterval(() => {
      const t = (Date.now() - t0) / 1e3;
      rollDeg.value = Math.sin(t * 1.1) * DEMO_AMP_Y;
      pitchDeg.value = Math.sin(t * 0.75 + 1.1) * DEMO_AMP_X;
      active.value = true;
    }, 30);
  }
  function stopDemo() {
    if (demoTimer !== null) {
      clearInterval(demoTimer);
      demoTimer = null;
    }
  }
  const motionHandler = (res) => {
    active.value = true;
    source.value = "motion";
    lastBeta.value = typeof res.beta === "number" ? res.beta : null;
    lastGamma.value = typeof res.gamma === "number" ? res.gamma : null;
    if (!logged) {
      logged = true;
      console.log(
        "[useDeviceTilt] mode=motion beta/gamma =",
        res.beta,
        res.gamma,
        "（有数值=传感器已生效，卡片会随手机倾斜）"
      );
    }
    const b = typeof res.beta === "number" && isFinite(res.beta) ? res.beta : null;
    const g = typeof res.gamma === "number" && isFinite(res.gamma) ? res.gamma : null;
    if (b !== null)
      baseBeta = baseBeta === null ? b : baseBeta;
    if (g !== null)
      baseGamma = baseGamma === null ? g : baseGamma;
    const targetRoll = g !== null && baseGamma !== null ? clamp((g - baseGamma) * sensitivity, -maxDeg, maxDeg) : 0;
    const targetPitch = b !== null && baseBeta !== null ? clamp((b - baseBeta) * sensitivity, -maxDeg, maxDeg) : 0;
    sRoll += (targetRoll - sRoll) * 0.15;
    sPitch += (targetPitch - sPitch) * 0.15;
    rollDeg.value = sRoll;
    pitchDeg.value = sPitch;
  };
  const accelHandler = (res) => {
    active.value = true;
    source.value = "accel";
    const rx = clamp(res.x / G, -1, 1);
    const ry = clamp(res.y / G, -1, 1);
    sRoll += (rx - sRoll) * 0.15;
    sPitch += (ry - sPitch) * 0.15;
    rollDeg.value = clamp(sRoll * maxDeg, -maxDeg, maxDeg);
    pitchDeg.value = clamp(sPitch * maxDeg, -maxDeg, maxDeg);
  };
  function startAccelerometer() {
    mode = "accel";
    common_vendor.index.startAccelerometer({
      interval: "game",
      success: () => {
        common_vendor.index.onAccelerometerChange(accelHandler);
      },
      fail: () => {
        running = false;
        mode = "none";
      }
    });
  }
  function start() {
    if (running)
      return;
    running = true;
    if (wxApi && typeof wxApi.startDeviceMotionListening === "function") {
      mode = "motion";
      console.log("[useDeviceTilt] 启动 DeviceMotion（beta/gamma）");
      wxApi.startDeviceMotionListening({
        interval: "game",
        success: () => {
          var _a;
          (_a = wxApi.onDeviceMotionListening) == null ? void 0 : _a.call(wxApi, motionHandler);
        },
        fail: () => {
          console.log("[useDeviceTilt] DeviceMotion 启动失败，退回加速度计");
          if (mode === "motion")
            startAccelerometer();
        }
      });
    } else {
      console.log("[useDeviceTilt] 无 startDeviceMotionListening，用加速度计");
      startAccelerometer();
    }
  }
  function stop() {
    var _a, _b;
    stopDemo();
    running = false;
    sRoll = 0;
    sPitch = 0;
    baseBeta = null;
    baseGamma = null;
    rollDeg.value = 0;
    pitchDeg.value = 0;
    active.value = false;
    lastBeta.value = null;
    lastGamma.value = null;
    source.value = "none";
    if (mode === "motion" && wxApi) {
      try {
        (_a = wxApi.offDeviceMotionListening) == null ? void 0 : _a.call(wxApi, motionHandler);
        (_b = wxApi.stopDeviceMotionListening) == null ? void 0 : _b.call(wxApi);
      } catch {
      }
    } else if (mode === "accel") {
      common_vendor.index.offAccelerometerChange(accelHandler);
      common_vendor.index.stopAccelerometer();
    }
    mode = "none";
  }
  common_vendor.onMounted(start);
  common_vendor.onUnmounted(stop);
  const cardTransform = common_vendor.computed(
    () => `perspective(${PERSPECTIVE_PX}px) rotateX(${(BASE_X + pitchDeg.value).toFixed(2)}deg) rotateY(${rollDeg.value.toFixed(2)}deg)`
  );
  const parallaxFar = common_vendor.computed(
    () => `transform: translate(${(-rollDeg.value * 0.9).toFixed(2)}px, ${(-pitchDeg.value * 0.9).toFixed(2)}px);`
  );
  const parallaxNear = common_vendor.computed(
    () => `transform: translate(${(rollDeg.value * 1.8).toFixed(2)}px, ${(pitchDeg.value * 1.8).toFixed(2)}px);`
  );
  return {
    rollDeg,
    pitchDeg,
    active,
    cardTransform,
    parallaxFar,
    parallaxNear,
    lastBeta,
    lastGamma,
    source,
    start,
    stop,
    startDemo,
    stopDemo
  };
}
exports.useDeviceTilt = useDeviceTilt;
