"use strict";exports.genClientToken=function(){return`ct_${Date.now()}_${Math.random().toString(36).slice(2,10)}`};
