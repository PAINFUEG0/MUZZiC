/** @format */

import axios from "axios";
import { util, cipher } from "node-forge";
import { Track } from "../../shared/types";

export class Saavn {
  static readonly PREFIX = "saavn:";

  IV = util.createBuffer("00000000");
  KEY = util.createBuffer("38346591");
  API = "https://www.jiosaavn.com/api.php?api_version=4&_format=json&_marker=0&ctx=web6dot0";

  async fetchChunks(url: string) {
    const perChunk = 30;
    const maxCount = 300;
    const { data } = await axios(url + "&n=" + maxCount);
    const chunksCount = Math.ceil(Math.min(data.total, maxCount) / perChunk);
    return await Promise.all(Array.from({ length: chunksCount }, (_, i) => axios(`${url}&n=${perChunk}&p=${i + 1}`).catch(() => ({ data: { results: [] } }))));
  }

  async search(query: string): Promise<Track[]> {
    return (await this.fetchChunks(`${this.API}&__call=search.getResults&q=${query}`))
      .flatMap((r) => r.data.results)
      .map(
        (track) =>
          ({
            channels: 2,
            id: track.id,
            codec: "aac",
            layout: "stereo",
            name: track.title,
            title: track.title,
            lyrics: "No lyrics found",
            album: track.more_info.album,
            duration: track.more_info.duration,
            explicit: track.explicit_content !== "0",
            path: Saavn.PREFIX + track.more_info.encrypted_media_url,
            // prettier-ignore
            artists: Array.from(new Set(Object.values(track.more_info.artistMap).flat().map((a: any) => a.name))),
            resolution: { bitDepth: 0, bitrate: 320 * 1024, name: "SR", sampleFormat: "s16p", sampleRate: 44100 },
            thumb: track.image.replace("150x150", "500x500").replaceAll("50x50", "500x500").replaceAll("http://", "https://"),
          }) satisfies Track,
      );
  }

  async getPlayable(encryptedURL: string) {
    const decipher = cipher.createDecipher("DES-ECB", this.KEY);
    decipher.start({ iv: this.IV });
    decipher.update(util.createBuffer(Buffer.from(encryptedURL, "base64").toString("binary")));
    decipher.finish();

    return decipher.output.getBytes().replace("_96", "_320");
  }
}

export const saavn = new Saavn();
