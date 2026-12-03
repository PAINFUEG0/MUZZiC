/** @format */

import eˉ from "electron";
import { api } from "./server";
import { rpcClient } from "./rpc";
import { gaana } from "./helpers/gaana";
import { saavn } from "./helpers/saavn";
import * as local from "./helpers/local";
import * as constants from "./constants";
import * as bin from "./helpers/binaries.js";
import * as settings from "./helpers/settings";
import { transcode } from "./helpers/transcode";
import { getResourceUsages } from "./helpers/usages";

import type { API } from "../shared/types";
import type { AxiosProgressEvent } from "axios";

const sources = { saavn, gaana };

export function registerHandles(win: eˉ.BrowserWindow) {
  Object.entries({
    getPort: () => Promise.resolve(api.port),
    getThumbPath: () => Promise.resolve(constants.directories.thumbnails),

    checkDLP: () => bin.checkBinary(constants.bin.dlp.path, "--version"),
    checkFFMPEG: () => bin.checkBinary(constants.bin.ffmpeg.path, "-v", "quiet"),
    checkFFPROBE: () => bin.checkBinary(constants.bin.ffprobe.path, "-v", "quiet"),

    downloadDLP: () => bin.downloadBinary(constants.bin.dlp, onProgress),
    downloadFFMPEG: () => bin.downloadBinary(constants.bin.ffmpeg, onProgress),
    downloadFFPROBE: () => bin.downloadBinary(constants.bin.ffprobe, onProgress),

    getMediaFolder: () => settings.getMediaFolder(),
    getAllMeta: (_: eˉ.IpcMainInvokeEvent) => local.getAllMeta(),
    getPcmFormat: (_: eˉ.IpcMainInvokeEvent) => settings.getPcmFormat(),
    getMeta: (_: eˉ.IpcMainInvokeEvent, ...args) => local.getMeta(...args),
    getTree: (_: eˉ.IpcMainInvokeEvent, ...args) => local.getTree(...args),

    setTree: (_: eˉ.IpcMainInvokeEvent, ...args) => local.setTree(...args),
    setMeta: (_: eˉ.IpcMainInvokeEvent, ...args) => local.setMeta(...args),
    setPcmFormat: (_: eˉ.IpcMainInvokeEvent, ...args) => settings.setPcmFormat(...args),
    setMediaFolder: (_: eˉ.IpcMainInvokeEvent, ...args) => settings.setMediaFolder(...args),

    deleteMeta: (_: eˉ.IpcMainInvokeEvent, ...args) => local.deleteMeta(...args),
    deleteTree: (_: eˉ.IpcMainInvokeEvent, ...args) => local.deleteTree(...args),

    scan: (_: eˉ.IpcMainInvokeEvent, ...args) => local.scan(...args),
    transcode: (_: eˉ.IpcMainInvokeEvent, ...args) => transcode(...args),
    deleteThumbnails: (_: eˉ.IpcMainInvokeEvent, ...args) => local.deleteThumbnails(...args),
    extractAndSaveMetadata: (_: eˉ.IpcMainInvokeEvent, ...args) => local.extractAndSaveMetadata(...args),

    close: () => Promise.resolve(eˉ.app.quit()),
    minimize: () => Promise.resolve(win.minimize()),
    usage: (_: eˉ.IpcMainInvokeEvent, ...args) => getResourceUsages(...args),
    openExternal: (_: eˉ.IpcMainInvokeEvent, ...args) => eˉ.shell.openExternal(...args),
    setFullscreenMode: (_: eˉ.IpcMainInvokeEvent, ...args) => Promise.resolve(win.setFullScreen(...args)),
    openFolderDialog: async () => (await eˉ.dialog.showOpenDialog({ properties: ["openDirectory"] })).filePaths?.[0] || null,

    search: (_: eˉ.IpcMainInvokeEvent, source, query) => sources[source].search(query).catch(() => []),

    setActivity: (_: eˉ.IpcMainInvokeEvent, ...args) => {
      if (args[0] === null) return rpcClient.clearActivity().catch(() => {});

      return rpcClient
        .setActivity({
          pid: process.ppid,
          activity: {
            type: 2,
            name: args[0]?.title || "MUZZiC",
            state: args[0]?.album || "Nothing is being played right now",
            ...(args[0] ? { timestamps: { start: args[0].start, end: args[0].end } } : {}),
            assets: { large_text: args[0]?.artist || "contact@painfuego.xyz", large_image: args[0]?.thumbnail || "https://i.pinimg.com/originals/ce/7b/b3/ce7bb36866f38c1bf71352b6c32ecbb5.gif" },
            buttons: [
              { label: "𝅘𝅥𝅯  Get the app", url: "https://github.com/PAINFUEG0/MUZZIC/releases/latest" },
              ...(args[0]?.title
                ? [
                    {
                      label: "𝅘𝅥𝅯  Get the song",
                      url:
                        `https://song-aggregator.vercel.app/song` +
                        `?title=${encodeURIComponent(args[0].title)}` +
                        `&duration=${encodeURIComponent(Math.round((args[0].end - args[0].start) / 1000))}` +
                        (args[0].album.slice(8) !== "Unknown" ? `&album=${encodeURIComponent(args[0].album.slice(8))}` : "") +
                        (args[0].artist.slice(11) !== "Unknown" ? `&artist=${encodeURIComponent(args[0].artist.slice(11))}` : ""),
                    },
                  ]
                : []),
            ],
          },
        })
        .catch(() => {});
    },
  } satisfies {
    [K in keyof API]: (event: eˉ.IpcMainInvokeEvent, ...args: Parameters<API[K]>) => ReturnType<API[K]>;
  }).forEach(([K, V]) => eˉ.ipcMain.handle(K, V));
}

const onProgress = (e: AxiosProgressEvent) => api.broadcast({ type: "PROGRESS", data: "BIN", current: e.loaded, total: e.total ?? Number.NaN });
