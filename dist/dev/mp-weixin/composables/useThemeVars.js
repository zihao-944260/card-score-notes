"use strict";
const common_vendor = require("../common/vendor.js");
const styles_theme = require("../styles/theme.js");
function useThemeVars(name = "light") {
  const vars = common_vendor.computed(() => styles_theme.varsStyle(name));
  return { vars };
}
exports.useThemeVars = useThemeVars;
