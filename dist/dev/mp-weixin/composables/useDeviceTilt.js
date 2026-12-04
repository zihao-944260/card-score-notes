"use strict";
const common_vendor = require("../common/vendor.js");
const G = 9.8;
const BASE_X = 0;
const PERSPECTIVE_PX = 900;
function tiltMatrix(pitchDeg, rollDeg) {
  const a = pitchDeg * Math.PI / 180;
  const b = rollDeg * Math.PI / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const cb = Math.cos(b);
  const sb = Math.sin(b);
  const p = -1 / PERSPECTIVE_PX;
  return [
    cb,
    sa * sb,
    -ca * sb,
    -p * ca * sb,
    0,
    ca,
    sa,
    p * sa,
    sb,
    -sa * cb,
    ca * cb,
    p * ca * cb,
    0,
    0,
    0,
    1
  ];
}
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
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
    const b = typeof res.beta === "number" && isFinite(res.beta) ? res.beta : null;
    const g = typeof res.gamma === "number" && isFinite(res.gamma) ? res.gamma : null;
    lastBeta.value = b;
    lastGamma.value = g;
    if (!logged) {
      logged = true;
      console.log(
        "[useDeviceTilt] mode=motion beta/gamma =",
        b,
        g,
        "（有数值=传感器已生效，卡片会随手机倾斜）"
      );
    }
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
    if (typeof common_vendor.index.startDeviceMotionListening === "function" && typeof common_vendor.index.onDeviceMotionChange === "function") {
      mode = "motion";
      console.log("[useDeviceTilt] 启动 DeviceMotion（beta/gamma）");
      common_vendor.index.startDeviceMotionListening({
        interval: "ui",
        success: () => {
          common_vendor.index.onDeviceMotionChange(motionHandler);
        },
        fail: (err) => {
          console.log("[useDeviceTilt] DeviceMotion 启动失败，退回加速度计", err);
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
    if (mode === "motion") {
      try {
        common_vendor.index.offDeviceMotionChange(
          motionHandler
        );
        common_vendor.index.stopDeviceMotionListening({ fail: () => {
        } });
      } catch {
      }
    } else if (mode === "accel") {
      common_vendor.index.offAccelerometerChange(accelHandler);
      common_vendor.index.stopAccelerometer({ fail: () => {
      } });
    }
    mode = "none";
  }
  common_vendor.onMounted(start);
  common_vendor.onUnmounted(stop);
  const cardTransform = common_vendor.computed(
    () => `transform: matrix3d(${tiltMatrix((BASE_X + pitchDeg.value) * 0.5, rollDeg.value * 0.5).map((n) => n.toFixed(6)).join(",")});`
  );
  const parallaxFar = common_vendor.computed(
    () => `transform: translate(${(-rollDeg.value * 0.9).toFixed(2)}px, ${(-pitchDeg.value * 0.9).toFixed(2)}px);`
  );
  const parallaxNear = common_vendor.computed(
    () => `transform: translate(${(rollDeg.value * 0.4).toFixed(2)}px, ${(pitchDeg.value * 0.4).toFixed(2)}px);`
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
