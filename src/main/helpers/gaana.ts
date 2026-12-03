/** @format */

import fs from "node:fs";
import axios from "axios";
import path from "node:path";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { Track } from "../../shared/types";
import { directories, bin } from "../constants";
import { ChildProcess, ChildProcessByStdio, spawn } from "node:child_process";

export class Gaana {
  PREFIX = "gaana:";
  proc?: ChildProcess;
  IV = Buffer.from("xC4dmVJAq14BfntX");
  KEY = Buffer.from("gy1t#b@jl(b$wtme");

  cacheSize = 0;
  CACHE_LIMIT = 256 * 1024 * 1024;
  child: ChildProcessByStdio<null, null, null> | undefined;
  cache = new Map<string, { file: string; size: number }>();

  async search(query: string) {
    const res = await axios(`https://gaana-plugin-api.vercel.app/api/search/songs?q=${encodeURIComponent(query)}&limit=25`);

    return (
      await Promise.all<Track[]>(
        (res.data.data ?? []).map(
          // prettier-ignore
          async (t: { seokey: string; track_id: string; title: string; isrc: string; duration: string; album_seokey: string; album: string; album_id: string; artists: string; artist_seokeys: string; artist_ids: string; song_url: string; album_url: string; artworkUrl: string; }) => {
            

            return {
              channels: 2,
              codec: "aac",
              explicit: false,
              layout: "stereo",

              name: t.title,
              title: t.title,
              id: String(t.track_id),

              album: t.album,
              artists: [t.artists],
              lyrics: "No lyrics found",
              duration: Number(t.duration),
              thumb: t.artworkUrl.replace("_l.jpg", "_xl.jpg"),

              path: this.PREFIX + t.track_id,//stream.data.hlsUrl,
              resolution: { bitDepth: 0, bitrate: 128 * 1024, name: "SR", sampleFormat: "s16p", sampleRate: 44100 },
            } satisfies Track;
          },
        ),
      )
    ).filter(Boolean);
  }

  async #fetchHLS(id: string) {
    return axios(`https://gaana-plugin-api.vercel.app/api/stream?track_id=${encodeURIComponent(id)}`)
      .then((res) => res.data.hlsUrl)
      .catch(() => null);
  }

  async #download(hls: string, output: string) {
    // prettier-ignore
    const dlpArgs = ["--no-playlist", "--no-warnings", "--no-part", "--no-mtime", "--force-overwrites", "--fixup", "never", "--downloader", "m3u8:native", "-N", "16", "-f", "ba/b", "--ffmpeg-location", bin.ffmpeg.path, "-o", output, hls];
    const dlpProc = spawn(bin.dlp.path, dlpArgs, { stdio: ["ignore", "ignore", "ignore"] });
    const basename = path.basename(output);
    this.child = dlpProc;

    const dlpResult = await Promise.race([once(dlpProc, "close").then(() => dlpProc.exitCode), once(dlpProc, "error").then(() => "X")]);

    if (dlpResult !== 0)
      return void (await Promise.all(
        (await fs.promises.readdir(directories.temp).catch(() => [] as string[])).map(
          async (f) => f.startsWith(basename) && (await fs.promises.rm(path.join(directories.temp, f), { force: true }).catch(() => null)),
        ),
      ));
  }

  async #mux(input: string, output: string) {
    const mux = ["-y", "-i", input, "-vn", "-c:a", "aac", "-b:a", "320k", "-f", "adts", output];
    const ffmpegProc = spawn(bin.ffmpeg.path, mux, { stdio: ["ignore", "ignore", "ignore"] });
    this.child = ffmpegProc;

    const ffmpegResult = await Promise.race([once(ffmpegProc, "close").then(() => ffmpegProc.exitCode), once(ffmpegProc, "error").then(() => "X")]);
    if (ffmpegResult !== 0) return void (await fs.promises.rm(path.join(directories.temp, output), { force: true }).catch(() => null));
    fs.promises.rm(input).catch(() => null);
  }

  async getPlayable(id: string) {
    if (this.child && !this.child.killed) this.child.kill("SIGKILL");
    if (this.cache.has(id)) return this.cache.get(id)!.file;

    const hls = await this.#fetchHLS(id);
    if (!hls) return "";

    const uuid = randomUUID();
    const raw = path.resolve(directories.temp, `${uuid}.ts`);
    const muxed = path.resolve(directories.temp, `${uuid}.aac`);

    await this.#download(hls, raw);
    await this.#mux(raw, muxed);

    const size = (await fs.promises.stat(muxed))?.size;
    this.cache.set(id, { file: muxed, size });
    this.cacheSize += size;

    for (const [k, v] of this.cache) {
      if (this.cacheSize <= this.CACHE_LIMIT) break;
      ((this.cacheSize -= v.size), this.cache.delete(k));
      fs.promises.rm(v.file, { force: true }).catch(() => null);
    }

    return "file:///" + encodeURIComponent(muxed.replace(/\\/g, "/")).replace(/%2F/g, "/");
  }
}

export const gaana = new Gaana();
