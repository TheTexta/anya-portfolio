import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test, { type TestContext } from "node:test";

type FixtureMode = "normal" | "fail" | "hang" | "forced-timeout" | "encoder-timeout" | "early-exit";
const encoderTimeoutMs = 120_000;

// Run only on the hosted Linux runner. Uses the real backend entry point with
// a deterministic ffmpeg stand-in; real encoding remains covered by player runs.
async function checkCleanup(t: TestContext, modes: FixtureMode[]) {
  assert.equal(process.platform, "linux", "hosted Linux only");
  const root = mkdtempSync(join(tmpdir(), "anya-cleanup-regression-"));
  try {
    const bin = join(root, "bin");
    const temp = join(root, "temp");
    mkdirSync(bin); mkdirSync(temp);
    const marker = join(root, "generated");
    const ffmpeg = join(bin, "ffmpeg");
    writeFileSync(ffmpeg, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const output = process.argv.at(-1);
fs.writeFileSync(output, 'partial media');
fs.writeFileSync(process.env.FIXTURE_MARKER + '.tmp', JSON.stringify({ pid: process.pid, output }));
fs.renameSync(process.env.FIXTURE_MARKER + '.tmp', process.env.FIXTURE_MARKER);
if (['hang', 'forced-timeout', 'encoder-timeout', 'early-exit'].includes(process.env.FIXTURE_MODE)) setInterval(() => {}, 1000);
else if (process.env.FIXTURE_MODE === 'fail' && path.basename(output) !== 'film.mp4') process.exit(7);
`);
    chmodSync(ffmpeg, 0o755);
    const waitFor = async (check: () => boolean | Promise<boolean>) => {
      for (let i = 0; i < 500; i++) {
        t.signal.throwIfAborted();
        if (await check()) return;
        await delay(20);
      }
      throw new Error("backend did not reach expected state");
    };
    const encoderLive = (pid: number, group: number) => {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
        const [state, , pgid] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        return state !== "Z" && Number(pgid) === group;
      } catch (error) {
        if (["ENOENT", "ESRCH"].includes((error as NodeJS.ErrnoException).code || "")) return false;
        throw error;
      }
    };
    const siblings = join(temp, "anya-player-media-other-run");
    mkdirSync(siblings); writeFileSync(join(siblings, "keep"), "other run");
    const traces = join(temp, "trace.zip"); writeFileSync(traces, "trace evidence");
    const before = readdirSync(temp).sort();
    for (const mode of modes) {
      rmSync(marker, { force: true });
      const startedAt = performance.now();
      const child = spawn(process.execPath, ["--import", "tsx", resolve("tests/player/backend.ts")], {
        env: { ...process.env, TMPDIR: temp, TSX_DISABLE_CACHE: "1", PATH: `${bin}:${process.env.PATH}`, FIXTURE_MODE: mode, FIXTURE_MARKER: marker },
        detached: true, // Linux setsid: the backend and its encoder have their own group.
        stdio: ["ignore", "ignore", "pipe"],
      });
      let output = "";
      child.stderr.on("data", data => { output += data; });
      await once(child, "spawn");
      const group = child.pid!;
      assert.ok(group > 1 && group !== process.pid);
      const stopGroup = () => {
        try { process.kill(-group, "SIGKILL"); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
      };
      // Wait for stderr to drain when asserting on the encoder failure.
      const exited = once(child, mode === "encoder-timeout" ? "close" : "exit");
      const waitForExit = (timeout = 5000) => Promise.race([exited, delay(timeout, undefined, { ref: false }).then(() => {
        throw new Error(`${mode} backend did not exit within ${timeout} ms: ${output}`);
      })]);
      let encoder: number | undefined;
      let partialMedia: string | undefined;
      t.signal.addEventListener("abort", stopGroup, { once: true });
      try {
        t.signal.throwIfAborted();
        if (mode === "normal") {
          await waitFor(() => {
            const dirs = readdirSync(temp).filter(name => name !== "anya-player-media-other-run" && name.startsWith("anya-player-media-"));
            return dirs.some(name => readdirSync(join(temp, name)).includes("master.m3u8"));
          });
          // Health confirms the server has bound before shutdown.
          await waitFor(async () => {
            try { return (await fetch("http://127.0.0.1:54338/health", { signal: AbortSignal.timeout(500) })).status === 200; } catch { return false; }
          });
          child.kill("SIGTERM");
        } else if (mode !== "fail") {
          await waitFor(() => { try { return !!readFileSync(marker, "utf8"); } catch { return false; } });
          const generated = JSON.parse(readFileSync(marker, "utf8")) as { pid: number; output: string };
          encoder = generated.pid;
          assert.ok(encoderLive(encoder, group));
          if (mode === "early-exit") {
            child.kill("SIGKILL");
            await waitForExit();
            assert.ok(encoderLive(encoder, group), "fault must leave encoder alive");
            continue; // The finally block must also handle a dead group leader.
          }
          if (mode === "forced-timeout") {
            await delay(100);
            assert.ok(encoderLive(encoder, group));
            continue; // Exercise the harness's process-group failsafe while the encoder is alive.
          }
          if (mode === "encoder-timeout") {
            // Leave the backend running so execFile's own deadline terminates ffmpeg.
            partialMedia = generated.output;
            assert.equal(readFileSync(partialMedia, "utf8"), "partial media");
          } else {
            child.kill("SIGINT");
          }
        }
        const result = mode === "encoder-timeout" ? await waitForExit(encoderTimeoutMs + 10_000) : await waitForExit();
        assert.deepEqual(result, [mode === "normal" ? 143 : mode === "hang" ? 130 : 1, null], output);
        if (mode === "fail") assert.match(JSON.parse(readFileSync(marker, "utf8")).output, /144p\.m3u8$/);
        if (partialMedia !== undefined) {
          assert.ok(performance.now() - startedAt >= encoderTimeoutMs, "backend exited before the encoder deadline");
          assert.match(output, /signal: 'SIGKILL'/);
          assert.equal(existsSync(dirname(partialMedia)), false, "backend left its partial media directory");
        }
        if (encoder) assert.equal(encoderLive(encoder, group), false, "backend left encoder running");
        assert.deepEqual(readdirSync(temp).sort(), before);
        assert.equal(readFileSync(join(siblings, "keep"), "utf8"), "other run");
        assert.equal(readFileSync(traces, "utf8"), "trace evidence");
      } finally {
        t.signal.removeEventListener("abort", stopGroup);
        stopGroup();
        await waitForExit();
        if (encoder) {
          const pid = encoder;
          await waitFor(() => !encoderLive(pid, group));
          console.log({ mode, group, encoder, live: false });
        }
      }
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test("backend cleans only owned media after shutdown, failure and interruption", { timeout: 120_000 }, (t) =>
  checkCleanup(t, ["normal", "normal", "fail", "hang", "forced-timeout", "early-exit"]));

test("backend kills a timed-out encoder and cleans only owned media", { timeout: encoderTimeoutMs + 25_000 }, (t) =>
  checkCleanup(t, ["encoder-timeout"]));
