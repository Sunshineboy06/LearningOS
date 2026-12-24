const fs = require('node:fs');
const stat = fs.statSync;
fs.statSync = function (file, ...args) {
  if (/(^|[\\/])\.env(?:\.|$)/.test(String(file))) return undefined;
  return stat.call(this, file, ...args);
};
require('node:module').syncBuiltinESMExports();
