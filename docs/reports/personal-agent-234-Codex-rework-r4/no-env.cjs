const fs = require('node:fs');
const stat = fs.statSync;
fs.statSync = function(path,...args) {
  if (/[\\/]\.env(?:\.|$)/.test(String(path))) return undefined;
  return stat.call(this,path,...args);
};
require('node:module').syncBuiltinESMExports();
