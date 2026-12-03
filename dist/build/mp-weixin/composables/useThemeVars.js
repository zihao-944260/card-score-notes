"use strict";const e=require("../common/vendor.js"),r=require("../styles/theme.js");exports.useThemeVars=function(s="light"){return{vars:e.computed(()=>r.varsStyle(s))}};
