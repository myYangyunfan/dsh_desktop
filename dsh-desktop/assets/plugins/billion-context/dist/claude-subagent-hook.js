import { createRequire as __biliCreateRequire } from 'node:module';
const require = __biliCreateRequire(import.meta.url);
import{LANE_TOKEN_MARKER,mintClaudeLaneToken}from"./chunks/bili-JDBFBCEL.js";import"./chunks/bili-NVEUXNSF.js";import{readFileSync}from"fs";function subagentStartHookOutput(){return{hookSpecificOutput:{hookEventName:"SubagentStart",additionalContext:`${LANE_TOKEN_MARKER}${mintClaudeLaneToken()}`}}}function main(){try{readFileSync(0,"utf8")}catch{}process.stdout.write(`${JSON.stringify(subagentStartHookOutput())}
`)}if(process.argv[1]!==void 0&&process.argv[1].includes("claude-subagent-hook")){try{main()}catch{}}export{subagentStartHookOutput};
