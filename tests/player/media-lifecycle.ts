import { execFile, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Own exactly one directory; never remove the temp parent or sibling runs.
export function createMediaLifecycle() {
  const media = mkdtempSync(join(tmpdir(), "anya-player-media-"));
  let child: ChildProcess | undefined;
  let server: Server | undefined;
  let stopping = false;
  const cleanup = () => rmSync(media, { recursive: true, force: true });
  process.once("exit", cleanup);
  const shutdown = (code: number) => {
    if (stopping) return;
    stopping = true;
    // ffmpeg writes only disposable media. Stop it before removing its output.
    child?.kill("SIGKILL");
    const deadline = setTimeout(() => {
      server?.closeAllConnections();
      process.exit(code);
    }, 1500);
    const finish = () => { clearTimeout(deadline); process.exit(code); };
    const close = () => {
      if (server?.listening) server.close(finish);
      else finish();
    };
    if (child && child.exitCode === null && child.signalCode === null) child.once("close", close);
    else close();
  };
  process.on("SIGTERM", () => shutdown(143));
  process.on("SIGINT", () => shutdown(130));
  process.on("SIGHUP", () => shutdown(129));
  return {
    media,
    attach(value: Server) {
      server = value;
      server.once("error", error => { console.error(error); shutdown(1); });
    },
    generate(args: string[]) {
      return new Promise<void>((resolve, reject) => {
        child = execFile("ffmpeg", args, { timeout: 120_000, killSignal: "SIGKILL" }, error => {
          child = undefined;
          if (stopping) return;
          if (error) reject(error);
          else resolve();
        });
      });
    },
  };
}
