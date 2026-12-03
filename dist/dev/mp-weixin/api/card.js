"use strict";
const api_request = require("./request.js");
function login(data) {
  return api_request.post("/auth/login", data, { noAuth: true });
}
function createRoom(data = {}) {
  return api_request.post("/rooms", data);
}
function joinRoom(data) {
  return api_request.post("/rooms/join", data);
}
function getRoomState(roomId, sinceVersion) {
  const params = {};
  if (sinceVersion !== void 0)
    params["sinceVersion"] = String(sinceVersion);
  return api_request.get(`/rooms/${roomId}/state`, {}, params);
}
function createClaim(roomId, data) {
  return api_request.post(`/rooms/${roomId}/claims`, data);
}
function listClaims(roomId, page = 1, pageSize = 20) {
  return api_request.get(`/rooms/${roomId}/claims`, {}, { page: String(page), pageSize: String(pageSize) });
}
function settle(roomId, data = {}) {
  return api_request.post(`/rooms/${roomId}/settle`, data);
}
function listSettlements(roomId) {
  return api_request.get(`/rooms/${roomId}/settlements`);
}
function getMyStats() {
  return api_request.get("/stats/me");
}
function getMyRooms() {
  return api_request.get("/stats/me/rooms");
}
exports.createClaim = createClaim;
exports.createRoom = createRoom;
exports.getMyRooms = getMyRooms;
exports.getMyStats = getMyStats;
exports.getRoomState = getRoomState;
exports.joinRoom = joinRoom;
exports.listClaims = listClaims;
exports.listSettlements = listSettlements;
exports.login = login;
exports.settle = settle;
