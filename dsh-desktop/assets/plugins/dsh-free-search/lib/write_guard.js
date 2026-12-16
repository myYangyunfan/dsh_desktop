// 断言进程只许写系统临时目录。
//
// 这条栅栏是被两次事故逼出来的：测试把用户真实的历史文件覆盖了。第一次是
// 延迟写落到已经还原的 DSH_HOME 上；第二次是读旧格式时排的压缩写，测试没
// 等它落地就删掉了 DSH_HOME。
//
// 延迟写现在会记下目标路径，但那仍然依赖每个用例都写对。栅栏不依赖任何用例：
// 进程是 tools/assert-*.mjs 时，目标不在系统临时目录下，就一个字节都不写。
import os from "node:os";
import path from "node:path";

const assertionProcess = /[\\/]tools[\\/]assert-[^\\/]+\.mjs$/.test(String(process.argv[1] ?? ""));

export function isAssertionProcess() {
  return assertionProcess;
}

export function writesAllowedPath(file) {
  if (!assertionProcess) return true;
  const tmp = path.resolve(os.tmpdir());
  const target = path.resolve(String(file));
  return target === tmp || target.startsWith(tmp + path.sep);
}
