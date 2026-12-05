/** @format */

import fs from "node:fs";
import path from "node:path";
import { gaana } from "./gaana";
import { saavn } from "./saavn";
import { once } from "node:events";
import { spawn } from "child_process";
import { settings } from "../database";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { directories, bin } from "../constants";
import { ChildProcess, ChildProcessByStdio } from "node:child_process";

let transcoded: string[] = [];
let child: ChildProcessByStdio<null, null, Readable> | undefined;

const manuallyKilled = new WeakSet<ChildProcess>();

const sources = { saavn, gaana };

export async function transcode(input: string) {
  child && !child.killed && (manuallyKilled.add(child), child.kill("SIGKILL"));

  const [, source, slug] = /^(saavn|gaana):(.+)$/.exec(input) ?? [];

  if (source && source in sources)
    return await sources[source as keyof typeof sources]
      .getPlayable(slug!)
      .then((r) => ({ success: true, data: r }))
      .catch((e) => ({ success: false, data: e.message }));

  const out = path.resolve(directories.temp, `${randomUUID()}.wav`);
  const format = (settings.get("pcmFormat") || "pcm_s16le") as string;

  transcoded.push(out);

  let err = "";
  const args = ["-hide_banner", "-loglevel", "error", "-i", input, "-map", "0:a:0", "-map_metadata", "-1", "-map_chapters", "-1", "-c:a", format, out];
  const proc = spawn(bin.ffmpeg.path, args, { stdio: ["ignore", "ignore", "pipe"] });
  proc.stderr.on("data", (chunk) => (err += chunk));
  child = proc;

  const result = await Promise.race([once(proc, "close").then(() => (manuallyKilled.has(proc) ? 0 : proc.exitCode)), once(proc, "error").then(() => (manuallyKilled.has(proc) ? 0 : "X"))]);

  if (result !== 0) return { success: false, data: err };
  return { success: true, data: "file:///" + encodeURIComponent(out.replace(/\\/g, "/")).replace(/%2F/g, "/") };
}

setInterval(async () => {
  for (let i = 0; i < transcoded.length - 1; i++)
    await fs.promises
      .rm(transcoded[i]!, { force: true })
      .then(() => (transcoded[i] = ""))
      .catch(() => null);

  transcoded = transcoded.filter((t) => !!t);
}, 10_000);
