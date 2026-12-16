import { createRequire as __biliCreateRequire } from 'node:module';
const require = __biliCreateRequire(import.meta.url);
import{VERSION,defaultLogFile,logTimestamp,maskIpsInText,maskUrlsForDiagnostics,redactSecretsInText}from"./bili-3AY2EVT3.js";import{appendFileSync,mkdirSync}from"fs";import path from"path";function logHostEvent(level,origin,msg){try{const file=defaultLogFile();mkdirSync(path.dirname(file),{recursive:true});const safe=maskUrlsForDiagnostics(maskIpsInText(redactSecretsInText(msg)));appendFileSync(file,`${logTimestamp()} [${level}] [v=${VERSION}] ${origin?`${origin} `:""}${safe}
`)}catch{}}export{logHostEvent};
