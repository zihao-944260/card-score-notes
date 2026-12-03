"use strict";
const common_vendor = require("../common/vendor.js");
const stores_card = require("../stores/card.js");
const api_card = require("../api/card.js");
const utils_logger = require("../utils/logger.js");
const HEARTBEAT_MS = 25e3;
const RECONNECT_BASE_MS = 1e3;
const RECONNECT_MAX_MS = 3e4;
function useRoomSocket(roomId, options = {}) {
  const card = stores_card.useCardStore();
  const connected = common_vendor.ref(false);
  const reconnecting = common_vendor.ref(false);
  const roomIdRef = common_vendor.isRef(roomId) ? roomId : common_vendor.ref(roomId);
  const rid = () => roomIdRef.value;
  let socketTask = null;
  let heartbeatTimer = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let disposed = false;
  function connect() {
    if (disposed)
      return;
    const room = rid();
    if (!room) {
      utils_logger.logger.warn("useRoomSocket", "roomId 为空，跳过连接");
      return;
    }
    if (socketTask) {
      closeSocket();
    }
    const token = card.getToken();
    if (!token) {
      utils_logger.logger.warn("useRoomSocket", "无 token，跳过 WS 连接");
      return;
    }
    const wsBase = getWsBase();
    const url = `${wsBase}/ws?token=${encodeURIComponent(token)}&roomId=${encodeURIComponent(room)}`;
    utils_logger.logger.debug("useRoomSocket", `连接 ${url}`);
    socketTask = common_vendor.index.connectSocket({
      url,
      complete: () => {
      }
    });
    socketTask.onOpen(() => {
      utils_logger.logger.info("useRoomSocket", "连接成功");
      connected.value = true;
      reconnecting.value = false;
      reconnectAttempts = 0;
      startHeartbeat();
      if (card.settings.keepScreenOn) {
        common_vendor.index.setKeepScreenOn({ keepScreenOn: true });
      }
    });
    socketTask.onMessage((res) => {
      try {
        const msg = JSON.parse(res.data);
        handleEvent(msg);
      } catch {
        utils_logger.logger.warn("useRoomSocket", "WS 消息解析失败");
      }
    });
    socketTask.onClose((res) => {
      utils_logger.logger.info("useRoomSocket", `连接关闭 code=${res.code}`);
      connected.value = false;
      clearHeartbeat();
      scheduleReconnect();
    });
    socketTask.onError((err) => {
      utils_logger.logger.error("useRoomSocket", "WS 错误", err.errMsg);
      connected.value = false;
    });
  }
  function handleEvent(msg) {
    switch (msg.event) {
      case "room.state":
        handleRoomState(msg.payload);
        break;
      case "claim.created":
        handleClaimCreated(msg.payload);
        break;
      case "member.joined":
      case "member.left":
        handleMemberChange(msg.payload);
        break;
      case "round.settled":
        handleRoundSettled(msg.payload);
        break;
      case "pong":
        break;
      default:
        utils_logger.logger.debug("useRoomSocket", `未知事件: ${msg.event}`);
    }
  }
  function handleRoomState(payload) {
    const state = payload;
    card.currentRoom = state;
    card.lastKnownVersion = state.stateVersion;
    checkUnreadTransfers();
  }
  function handleClaimCreated(payload) {
    const { from, to, amountCent, stateVersion } = payload;
    if (stateVersion) {
      card.lastKnownVersion = stateVersion;
    }
    syncState();
    if (to === card.authOpenId || isMyOpenId(to)) {
      card.unreadTransferCount++;
      if (card.settings.transferReminder) {
        card.activeTransferToast = {
          fromName: from,
          amountCent
        };
        setTimeout(() => {
          card.activeTransferToast = null;
        }, 2e3);
        if (card.settings.transferVibrate) {
          common_vendor.index.vibrateShort({ type: "short" });
        }
        if (card.settings.transferVoice) {
          playTransferSound();
        }
      }
    }
    if (card.settings.tableVerifyVoice) {
      playTableVerifySound();
    }
  }
  function handleMemberChange(_payload) {
    syncState();
  }
  function handleRoundSettled(payload) {
    const { balances, plan, matrix, round } = payload;
    if (card.currentRoom) {
      card.currentRoom.balances = balances;
      card.currentRoom.round = round;
    }
    card.settlement = {
      settlementId: String(payload["settlementId"] || ""),
      roomId: rid(),
      round,
      balances,
      plan,
      matrix,
      claimCount: 0,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  async function syncState() {
    const room = rid();
    if (!room)
      return;
    try {
      const state = await api_card.getRoomState(room, card.lastKnownVersion || void 0);
      if ("changed" in state && !state.changed)
        return;
      const roomState = state;
      card.currentRoom = roomState;
      card.lastKnownVersion = roomState.stateVersion;
    } catch (err) {
      utils_logger.logger.warn("useRoomSocket", "syncState 失败", err);
    }
  }
  function checkUnreadTransfers() {
    if (card.unreadTransferCount > 0) {
      utils_logger.logger.info("useRoomSocket", `有 ${card.unreadTransferCount} 笔未读转送`);
    }
  }
  function isMyOpenId(openId) {
    return openId === card.authOpenId;
  }
  let transferAudio = null;
  let verifyAudio = null;
  function ensureAudio(context, src) {
    if (!context) {
      const a = common_vendor.index.createInnerAudioContext();
      a.src = src;
      return a;
    }
    return context;
  }
  function playTransferSound() {
    try {
      transferAudio = ensureAudio(transferAudio, "/static/audio/ding.wav");
      transferAudio.stop();
      transferAudio.play();
    } catch (err) {
      utils_logger.logger.warn("useRoomSocket", "转送音效播放失败", err);
    }
  }
  function playTableVerifySound() {
    try {
      verifyAudio = ensureAudio(verifyAudio, "/static/audio/ding.wav");
      verifyAudio.stop();
      verifyAudio.play();
    } catch (err) {
      utils_logger.logger.warn("useRoomSocket", "全桌核对音效播放失败", err);
    }
  }
  function stopAudio() {
    for (const a of [transferAudio, verifyAudio]) {
      if (a) {
        try {
          a.stop();
          a.destroy();
        } catch {
        }
      }
    }
    transferAudio = null;
    verifyAudio = null;
  }
  function startHeartbeat() {
    clearHeartbeat();
    heartbeatTimer = setInterval(() => {
      if (socketTask && connected.value) {
        try {
          socketTask.send({
            data: JSON.stringify({ type: "ping" }),
            complete: () => {
            }
          });
        } catch {
        }
      }
    }, HEARTBEAT_MS);
  }
  function clearHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }
  function scheduleReconnect() {
    if (disposed)
      return;
    reconnecting.value = true;
    const delay = Math.min(
      RECONNECT_BASE_MS * Math.pow(2, reconnectAttempts),
      RECONNECT_MAX_MS
    );
    reconnectAttempts++;
    utils_logger.logger.info("useRoomSocket", `重连延迟 ${delay}ms（第 ${reconnectAttempts} 次）`);
    reconnectTimer = setTimeout(() => {
      reconnecting.value = false;
      connect();
      syncState();
    }, delay);
  }
  function closeSocket() {
    clearHeartbeat();
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (socketTask) {
      try {
        socketTask.close({});
      } catch {
      }
      socketTask = null;
    }
    connected.value = false;
    if (card.settings.keepScreenOn) {
      common_vendor.index.setKeepScreenOn({ keepScreenOn: false });
    }
  }
  function getWsBase() {
    return "ws://localhost:3000";
  }
  function dispose() {
    disposed = true;
    stopAudio();
    closeSocket();
  }
  if (options.autoConnect !== false) {
    connect();
  }
  common_vendor.onHide(() => {
    if (card.settings.keepScreenOn) {
      common_vendor.index.setKeepScreenOn({ keepScreenOn: false });
    }
  });
  common_vendor.onShow(() => {
    if (!connected.value && !disposed) {
      connect();
      syncState();
    }
    if (card.settings.keepScreenOn) {
      common_vendor.index.setKeepScreenOn({ keepScreenOn: true });
    }
  });
  common_vendor.onUnmounted(() => {
    dispose();
  });
  return {
    connected,
    reconnecting,
    connect,
    close: closeSocket,
    syncState,
    dispose
  };
}
exports.useRoomSocket = useRoomSocket;
