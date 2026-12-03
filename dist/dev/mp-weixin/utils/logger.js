"use strict";
const PREFIX = "[card]";
function log(level, ...args) {
  {
    console.log(`${PREFIX} [${level}]`, ...args);
  }
}
const logger = {
  debug: (...args) => log("DEBUG", ...args),
  info: (...args) => log("INFO", ...args),
  warn: (...args) => log("WARN", ...args),
  error: (...args) => log("ERROR", ...args)
};
exports.logger = logger;
