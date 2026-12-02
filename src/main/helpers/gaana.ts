/** @format */

import axios from "axios";
import { Track } from "../../shared/types";
import { ChildProcess } from "node:child_process";

export class Gaana {
  PREFIX = "gaana:";
  proc?: ChildProcess;
  IV = Buffer.from("xC4dmVJAq14BfntX");
  KEY = Buffer.from("gy1t#b@jl(b$wtme");

  async search(query: string) {
    const res = await axios(`https://gaana-plugin-api.vercel.app/api/search/songs?q=${encodeURIComponent(query)}&limit=25`);

    return (
      await Promise.all<Track[]>(
        (res.data.data ?? []).map(
          // prettier-ignore
          async (t: { seokey: string; track_id: string; title: string; isrc: string; duration: string; album_seokey: string; album: string; album_id: string; artists: string; artist_seokeys: string; artist_ids: string; song_url: string; album_url: string; artworkUrl: string; }) => {
            const stream = await 
              axios(`https://gaana-plugin-api.vercel.app/api/stream?track_id=${encodeURIComponent(t.track_id)}`
            ).catch(() => null);


            if (!(stream)) return;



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

              path: this.PREFIX + stream.data.hlsUrl,
              resolution: { bitDepth: 0, bitrate: Number(stream.data.bitRate) * 1024, name: "SR", sampleFormat: "s16p", sampleRate: 44100 },
            } satisfies Track;
          },
        ),
      )
    ).filter(Boolean);
  }

  async getPlayable(hls: string) {
    return hls;
  }
}

export const gaana = new Gaana();
