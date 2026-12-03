"use strict";
var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => {
  __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
  return value;
};
const common_vendor = require("../common/vendor.js");
const constants_errorCode = require("../constants/error-code.js");
const stores_card = require("../stores/card.js");
const utils_logger = require("../utils/logger.js");
const BASE_URL = "http://localhost:3000/api";
const TIMEOUT = 15e3;
class ApiError extends Error {
  constructor(code, message, detail = "") {
    super(message);
    __publicField(this, "code");
    __publicField(this, "detail");
    this.name = "ApiError";
    this.code = code;
    this.detail = detail;
  }
}
function buildUrl(path, params) {
  let url = `${BASE_URL}${path}`;
  if (params) {
    const qs = Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    url += `?${qs}`;
  }
  return url;
}
function rawRequest(method, path, body, headers, params) {
  return new Promise((resolve, reject) => {
    const url = buildUrl(path, params);
    const finalHeaders = {
      "Content-Type": "application/json",
      ...headers
    };
    {
      const token = stores_card.useCardStore().getToken();
      if (token)
        finalHeaders["Authorization"] = `Bearer ${token}`;
    }
    common_vendor.index.request({
      url,
      method,
      data: body ?? void 0,
      header: finalHeaders,
      timeout: TIMEOUT,
      success: (res) => {
        const result = res.data;
        if (!result || typeof result.code !== "number") {
          reject(new ApiError(constants_errorCode.ErrorCode.SERVER_ERROR, "服务端返回格式异常"));
          return;
        }
        resolve(result);
      },
      fail: (err) => {
        utils_logger.logger.error("api", `${method} ${path} 传输失败`, err);
        reject(new ApiError(constants_errorCode.ErrorCode.SERVER_ERROR, "网络异常，请稍后重试", err.errMsg || ""));
      }
    });
  });
}
async function callOnce(method, path, body, options = {}, params) {
  try {
    const result = await rawRequest(method, path, body, void 0, params);
    if (result.code === constants_errorCode.ErrorCode.OK)
      return result.data;
    const error = new ApiError(result.code, result.message || "请求失败");
    if (!options.silent) {
      common_vendor.index.showToast({ title: error.message, icon: "none", duration: 2e3 });
    }
    throw error;
  } catch (err) {
    const apiError = err instanceof ApiError ? err : new ApiError(constants_errorCode.ErrorCode.SERVER_ERROR, "网络异常，请稍后重试", String(err));
    if (!(err instanceof ApiError) && !options.silent) {
      common_vendor.index.showToast({ title: apiError.message, icon: "none", duration: 2e3 });
    }
    throw apiError;
  }
}
function get(path, options = {}, params) {
  return callOnce("GET", path, void 0, options, params);
}
function post(path, body, options = {}) {
  return callOnce("POST", path, body, options);
}
exports.get = get;
exports.post = post;
