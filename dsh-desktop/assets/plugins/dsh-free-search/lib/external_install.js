// Installing an optional external engine from the settings page.
//
// The only reason this is its own module: it shells out to pnpm, and that is
// the one thing in this plugin that turns a click into a shell argument. Keeping
// it isolated makes the allowlist check impossible to bypass by accident.
//
// Progress is honestly reported as "stage + packages imported". pnpm's ndjson
// stream has no completion event per package download — `pnpm:fetching-progress`
// only emits `started` — so a percentage would be invented. See
// docs/engine-extension-plan.md §6.3.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** How long a single install may take before we give up on it. */
export const INSTALL_TIMEOUT_MS = 180_000;

/** Package namespaces that `pnpm add` may be pointed at. */
const ALLOWED_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

const stages = new Map();

/**
 * Locate pnpm.
 *
 * A DSH desktop install ships its own Node and pnpm under
 * `<dsh home>/dsh-runtimes/<runtime>/dependencies/`, and deliberately keeps
 * them off PATH. Shelling out to a bare `pnpm` therefore fails on a machine
 * that has no global pnpm, which is exactly the reported bug (#188).
 *
 * Resolution order:
 *   1. `<dsh home>/dsh-runtimes/<runtime>/dependencies/pnpm/bin/pnpm.cjs`
 *   2. `PNPM_HOME/pnpm.cjs`
 *   3. bare `pnpm` on PATH
 *
 * Never throws: a null result becomes a clear "pnpm is not available" message
 * at the call site instead of a package install failure.
 */
export function resolvePnpm({ dshHome, env = process.env } = {}) {
  const candidates = [];

  if (typeof dshHome === "string" && dshHome !== "") {
    const runtimesDir = path.join(dshHome, "dsh-runtimes");
    let entries = [];
    try {
      entries = fs.readdirSync(runtimesDir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      candidates.push(
        path.join(runtimesDir, entry.name, "dependencies", "pnpm", "bin", "pnpm.cjs"),
        path.join(runtimesDir, entry.name, "dependencies", "pnpm", "dist", "pnpm.mjs"),
      );
    }
  }

  const pnpmHome = String(env?.PNPM_HOME ?? "").trim();
  if (pnpmHome !== "") {
    candidates.push(path.join(pnpmHome, "pnpm.cjs"), path.join(pnpmHome, "pnpm.mjs"));
  }

  for (const script of candidates) {
    try {
      if (fs.existsSync(script)) {
        // Run the script with the Node already running the plugin: the managed
        // runtime ships a matching Node, and this avoids guessing which
        // node.exe belongs to a given runtime folder.
        return { executable: process.execPath, script };
      }
    } catch {
      // Unreadable path: try the next candidate.
    }
  }

  return { executable: null, script: null };
}

/**
 * How to actually run pnpm.
 *
 * With a resolved script the call is `node <script> ...` using an argument
 * array - no shell, no PATH lookup. Without one, the previous behaviour is
 * kept so a machine that does have pnpm on PATH still works.
 *
 * The PATH fallback has to go through cmd.exe on Windows: pnpm ships as
 * `pnpm.cmd` with no matching `.exe`, so `spawn("pnpm", …)` fails with ENOENT
 * and `spawn("pnpm.cmd", …)` fails with EINVAL (Node refuses to launch a
 * .cmd/.bat directly since the CVE-2024-27980 fix). Every argument reaching it
 * has already passed `isValidPackageName`, whose alphabet has no shell
 * metacharacters, so string joining cannot inject anything.
 */
export function pnpmInvocation(argv, platform = process.platform, resolved = null) {
  if (resolved !== null && resolved !== undefined && typeof resolved.script === "string") {
    return {
      command: resolved.executable ?? process.execPath,
      args: [resolved.script, ...argv],
      shell: false,
    };
  }
  if (platform === "win32") {
    return {
      command: process.env.ComSpec || "cmd.exe",
      // `/d` skips AutoRun, `/s` keeps quoting literal, `/c` runs and exits.
      args: ["/d", "/s", "/c", `pnpm ${argv.join(" ")}`],
      // The shell is cmd.exe itself, but Node must not add another one on top.
      shell: false,
    };
  }
  return { command: "pnpm", args: argv.slice(), shell: false };
}

/** Is this a package name pnpm will accept (no shell metacharacters, no flags)? */
export function isValidPackageName(name) {
  if (typeof name !== "string") return false;
  // Leading "-" would be read as a flag by pnpm.
  if (name.startsWith("-")) return false;
  return ALLOWED_NAME.test(name);
}

/** Snapshot the client polls; never undefined so the UI cannot spin forever. */
export function installStatus(packageName) {
  return stages.get(packageName) ?? {
    packageName,
    running: false,
    stage: "idle",
    imported: 0,
    message: "",
    ok: null,
  };
}

/** Fold one ndjson line into the state. Returns true when the line was understood. */
export function applyPnpmEvent(state, line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return false;
  }
  const name = event?.name;
  if (name === "pnpm:stage") {
    const stage = String(event.stage ?? "");
    if (stage.startsWith("resolution")) state.stage = "resolution";
    else if (stage.startsWith("importing")) state.stage = "importing";
    else if (stage === "done" || stage === "finished") state.stage = "done";
    return true;
  }
  if (name === "pnpm:progress") {
    // One event per (package, status); a package reaches `resolved` then
    // `imported` (or `found_in_store` when it is already cached).
    const id = String(event.packageId ?? "");
    if (!id) return true;
    state.seen ??= new Set();
    if (event.status === "imported" || event.status === "found_in_store") {
      if (!state.importedIds) state.importedIds = new Set();
      state.importedIds.add(id);
      state.imported = state.importedIds.size;
    }
    state.seen.add(id);
    return true;
  }
  if (name === "pnpm:summary") {
    state.stage = "done";
    return true;
  }
  return false;
}

/**
 * Start `pnpm add <packageName>` inside the profile and stream its progress.
 *
 * Resolves with `{ ok, code?, message?, installed? }`; the same values land in
 * `installStatus()`, so a client that gave up polling still finds the result.
 */
export async function startInstall({ profileDir, packageName, timeoutMs = INSTALL_TIMEOUT_MS, dshHome }) {
  return await startPackageJob({ profileDir, packageName, timeoutMs, dshHome, verb: "add" });
}

/**
 * Start `pnpm remove <packageName>` inside the profile.
 *
 * Shares the install bookkeeping (one job per package, the same ndjson folding):
 * after a removal the discovery rescan is what makes the engine vanish at
 * runtime, and the UI needs the same running / done / failed states.
 */
export async function startRemove({ profileDir, packageName, timeoutMs = INSTALL_TIMEOUT_MS, dshHome }) {
  return await startPackageJob({ profileDir, packageName, timeoutMs, dshHome, verb: "remove" });
}

async function startPackageJob({ profileDir, packageName, timeoutMs = INSTALL_TIMEOUT_MS, dshHome, verb }) {
  if (!isValidPackageName(packageName)) {
    return { ok: false, code: "invalid-package-name", message: `"${packageName}" is not a valid package name` };
  }
  const current = stages.get(packageName);
  if (current?.running === true) {
    return { ok: false, code: "already-running", message: `"${packageName}" already has a pending job` };
  }
  const state = { packageName, running: true, stage: "resolution", imported: 0, message: "", ok: null };
  stages.set(packageName, state);

  return await new Promise((resolve) => {
    let settled = false;
    let output = "";
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      state.running = false;
      state.ok = result.ok;
      state.message = result.message ?? "";
      if (result.ok) state.stage = "done";
      else if (state.stage !== "done") state.stage = "failed";
      resolve(result);
    };

    let child;
    // Snapshot the undeclared local packages before pnpm touches anything.
    // Every dsh profile ships a pnpm-workspace.yaml, so pnpm treats it as a
    // workspace root: anything real-directory in node_modules that
    // package.json does not declare — which is exactly how other plugins get
    // linked or copied in — is judged an orphan and moved to
    // node_modules/.ignored. The plugin does not fall over, but anything
    // pointing at that path (a symlink in another profile, a require from a
    // host) breaks. Reproduced in a temp profile: a real directory, undeclared,
    // plus a workspace file, is moved; the same directory without the
    // workspace file survives.
    //
    // We do not silence it with --ignore-workspace: that flag also drops the
    // profile's nodeLinker, allowBuilds and minimumReleaseAgeExclude, which
    // rewrites the layout for every other plugin. Instead, put back what pnpm
    // parked, after it is done.
    //
    // Declared outside the try on purpose: the close handler below needs it,
    // and spawn can throw before the job ever starts.
    const orphanedBefore = snapshotUndeclaredPackages(profileDir);
    try {
      // #188: a DSH desktop install ships pnpm inside its own runtime folder and
      // keeps it off PATH, so a bare `pnpm` fails there. Prefer that managed
      // copy; fall back to PATH for a machine that installed pnpm globally.
      const resolved = resolvePnpm({ dshHome });
      // `--reporter=ndjson` is the only reporter that emits machine-readable
      // events; the default one draws an interactive tree we cannot parse.
      const call = pnpmInvocation([verb, packageName, "--reporter=ndjson"], process.platform, resolved);
      child = spawn(call.command, call.args, {
        cwd: profileDir,
        shell: call.shell,
        windowsHide: true,
        env: process.env,
      });
    } catch (error) {
      finish({ ok: false, code: "install-failed", message: String(error?.message ?? error) });
      return;
    }

    const timerRef = setTimeout(() => {
      // On Windows the child is cmd.exe, so killing it directly would orphan
      // pnpm; /T takes the whole tree down.
      if (process.platform === "win32" && child.pid !== undefined) {
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => {});
      } else {
        try {
          child.kill();
        } catch {}
      }
      finish({ ok: false, code: "install-timeout", message: `install did not finish within ${timeoutMs / 1000}s` });
    }, timeoutMs);
    timer = timerRef;

    // ndjson 的行可能跨 chunk：必须把最后一段不完整的留到下次。
    // 逐块 split("\n") 的话，被截断的那一行会被当成非法行丢掉，
    // 导入计数和阶段显示会偏低或停在旧阶段，看起来像卡住。
    let carry = "";
    const onData = (chunk) => {
      const text = carry + String(chunk);
      output += String(chunk);
      const parts = text.split("\n");
      carry = parts.pop() ?? "";
      for (const line of parts) {
        if (line.trim() === "") continue;
        applyPnpmEvent(state, line);
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);

    child.on("error", (error) => {
      // A missing pnpm is a missing prerequisite, not a package failure: say
      // what is actually wrong and how to fix it (#188).
      if (error?.code === "ENOENT") {
        finish({ ok: false, code: "pnpm-missing", message: pnpmMissingMessage(packageName, profileDir) });
        return;
      }
      finish({ ok: false, code: "install-failed", message: String(error?.message ?? error) });
    });

    child.on("close", (code) => {
      // 补上最后一段没有换行结尾的 ndjson（pnpm 的最后一条事件常常如此）。
      if (carry.trim() !== "") {
        applyPnpmEvent(state, carry);
        carry = "";
      }
      // pnpm 跑完就把被它挪走的其他插件放回去。成功失败都要做：失败时它同样
      // 可能已经清过一遍 node_modules。
      const { restored, failed: restoreFailed } = restoreParkedPackages(profileDir, orphanedBefore);
      // 有包没还原时，别让用户以为一切正常：那些包现在解析不到。
      const restoreNote =
        restoreFailed.length === 0
          ? ""
          : `; ${restoreFailed.length} package(s) could not be moved back into node_modules ` +
            `(still under .ignored): ${restoreFailed.map((entry) => entry.name).join(", ")}`;
      // 超时 / 启动失败会先 finish（用户已经看到结果），本处理器随后才跑。
      // 那种情况下上面的 finish 会直接返回，还原结果没人看得到。这里把它补进
      // state —— installStatus 读的就是这个对象，下一次轮询能拿到。
      if (settled) {
        state.restored = restored;
        state.restoreFailed = restoreFailed;
        if (restoreFailed.length > 0) {
          state.message = `${state.message}${restoreNote}`;
        }
      }
      if (code === 0) {
        finish({
          ok: true,
          message: (verb === "remove" ? `removed ${packageName}` : `installed ${packageName}`) + restoreNote,
          installed: state.imported,
          restored,
          restoreFailed,
        });
        return;
      }
      // The PATH fallback goes through cmd.exe, which reports a missing pnpm as
      // "'pnpm' is not recognized" with exit code 1. Recognise that instead of
      // forwarding a shell message the user cannot act on.
      if (/is not recognized as an internal or external command|command not found/i.test(output)) {
        finish({ ok: false, code: "pnpm-missing", message: pnpmMissingMessage(packageName, profileDir) });
        return;
      }
      // pnpm 11 refuses packages younger than 24h by default; tell the user
      // plainly instead of surfacing "exit code 1".
      if (/ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION|minimumReleaseAge/i.test(output)) {
        finish({
          ok: false,
          code: "install-blocked",
          message:
            "pnpm refused the package: it was published less than 24 hours ago " +
            "(pnpm 11 defaults minimumReleaseAge to 1440 minutes). Wait out the cooldown, " +
            "or install manually with --config.minimumReleaseAge=0.",
        });
        return;
      }
      finish({
        ok: false,
        code: "install-failed",
        // 空输出时只报 "pnpm exited with 1" 等于什么都没说。把能定位的东西都带上：
        // 它跑了什么、在哪个目录、退出码。用户报错时这三样就够复现了。
        message:
          (trimOutput(output) ||
            `pnpm ${verb} ${packageName} exited with ${code} in ${profileDir}` +
              // state.imported 是数字（importedIds.size），不是数组。
              (state.imported > 0 ? ` after importing ${state.imported} package(s)` : "")) +
          restoreNote,
        restored,
        restoreFailed,
      });
    });
  });
}

/**
 * Undeclared packages sitting in node_modules as real directories.
 *
 * These are the ones pnpm may park under node_modules/.ignored while it
 * installs: they are in the tree, package.json does not mention them, and the
 * profile declares a workspace, so pnpm cannot account for them. Symlinked
 * packages are excluded — pnpm leaves those alone (verified against pnpm
 * 11.28.5), and moving a symlink would be pointless.
 */
export function snapshotUndeclaredPackages(profileDir) {
  const modulesDir = path.join(profileDir, "node_modules");
  const declared = new Set();
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(profileDir, "package.json"), "utf8"));
    for (const name of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) declared.add(name);
  } catch {
    return [];
  }

  const found = [];
  const walk = (dir, prefix) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const name = prefix + entry.name;
      if (entry.name.startsWith(".") || !entry.isDirectory() || entry.isSymbolicLink()) continue;
      if (entry.name.startsWith("@") && prefix === "") {
        walk(path.join(dir, entry.name), `${entry.name}/`);
        continue;
      }
      if (declared.has(name)) continue;
      if (!fs.existsSync(path.join(dir, entry.name, "package.json"))) continue;
      found.push(name);
    }
  };
  walk(modulesDir, "");
  return found;
}

/**
 * Put back what pnpm parked. Only packages that were there before the job and
 * are gone now are touched, and only when pnpm actually left them under
 * .ignored — anything else (a real uninstall, a package pnpm replaced) is left
 * to pnpm.
 */
export function restoreParkedPackages(profileDir, names) {
  const modulesDir = path.join(profileDir, "node_modules");
  const restored = [];
  const failed = [];
  for (const name of names) {
    const segments = name.split("/");
    const live = path.join(modulesDir, ...segments);
    if (fs.existsSync(live)) continue;
    const parked = path.join(modulesDir, ".ignored", ...segments);
    if (!fs.existsSync(parked)) continue;
    try {
      fs.mkdirSync(path.dirname(live), { recursive: true });
      fs.renameSync(parked, live);
      restored.push(name);
    } catch (error) {
      // 不能只记成功的：另一个插件的包留在 .ignored 下就永远解析不到，
      // 而安装结果显示一切正常，用户无从得知。把失败带回去给调用方展示。
      failed.push({ name, error: String(error?.message ?? error) });
    }
  }
  return { restored, failed };
}

/** What to tell the user when pnpm exists nowhere we looked. */
function pnpmMissingMessage(packageName, profileDir) {
  return (
    `pnpm is not available: no pnpm in the DSH runtime folder and none on PATH. ` +
    `Install pnpm, or run "pnpm add ${packageName}" in ${profileDir} manually.`
  );
}

/** Last few meaningful lines, for the failure message. */
function trimOutput(output) {
  const lines = String(output)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("{"));
  return lines.slice(-3).join(" ").slice(0, 400);
}

/** Forget a package's state (used by tests, and after a successful re-scan). */
export function resetInstallState(packageName) {
  if (packageName === undefined) stages.clear();
  else stages.delete(packageName);
}
