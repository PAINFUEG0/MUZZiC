/** @format */

export * from "./volumeUnit";
export * from "../stores/player";
import { EqNodes } from "./equalizer";
import { CrossFeed } from "./crossfeed";
import { Track } from "../../shared/types";
import { Modal } from "../components/utils/Modal";
import { dbToGain, safeAwait } from "../../shared/helpers";
import { useCallback, useEffect, useRef, useState } from "react";
import { crossfeedSettings, equalizerSettings, sleepTimer, volumeSettings } from "../stores";
import { playerMethods, playerQueue, playerIndex, playerState, playerProgress, analyzersNodes } from "./index";

export default function Player() {
  const ctx = useRef<AudioContext | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const source = useRef<MediaElementAudioSourceNode | null>(null);

  const [volume] = volumeSettings.use();
  const [, setMethods] = playerMethods.use();
  const [equalizer] = equalizerSettings.use();
  const [crossfeed] = crossfeedSettings.use();
  const [queue, setQueue] = playerQueue.use();
  const [index, setIndex] = playerIndex.use();
  const [state, setState] = playerState.use();
  const [, setAnalyzer] = analyzersNodes.use();
  const [sleepTime, setSleepTime] = sleepTimer.use();
  const [progress, setProgress] = playerProgress.use();

  const [error, setError] = useState("");

  const LG = useRef<GainNode | null>(null);
  const RG = useRef<GainNode | null>(null);
  const PG = useRef<GainNode | null>(null);
  const analyserLeft = useRef<AnalyserNode | null>(null);
  const analyserRight = useRef<AnalyserNode | null>(null);
  const analyserOverall = useRef<AnalyserNode | null>(null);
  const EQ = useRef<ReturnType<typeof EqNodes> | null>(null);
  const CF = useRef<ReturnType<typeof CrossFeed> | null>(null);

  const _state = useRef(state);
  const _queue = useRef(queue);
  const _progress = useRef(progress);
  const _sleepTime = useRef(sleepTime);

  const pause = useCallback(() => audioRef.current!.pause(), []);
  const resume = useCallback(() => audioRef.current!.play(), []);

  const clearQueue = useCallback(() => (setIndex(0), setQueue([])), []);
  const enqueue = useCallback((track: Track[]) => setQueue((q) => [...q, ...track]), []);

  const destroy = useCallback(() => {
    (clearQueue(), setProgress(0), audioRef.current!.pause(), (audioRef.current!.src = ""));
    setState((s) => ({ ...s, isPlaying: false, duration: 0, current: null }));
  }, []);

  const seekForward = useCallback(() => (audioRef.current!.currentTime += 10), []);
  const seekBackward = useCallback(() => (audioRef.current!.currentTime -= 10), []);
  const seekTo = useCallback((time: number) => (audioRef.current!.currentTime = time), []);

  const jumpTo = useCallback((i: number) => (setState((_) => ({ ..._, duration: 0 })), setIndex(i)), []);
  const skip = useCallback(() => setIndex((i) => (i == _queue.current.length - 1 ? i : (setState((_) => ({ ..._, duration: 0 })), i + 1))), []);
  const prev = useCallback(() => setIndex((i) => (_progress.current > 10 || i === 0 ? (seekTo(0), i) : (setState((_) => ({ ..._, duration: 0 })), Math.max(0, i - 1)))), []);

  useEffect(() => void (_state.current = state), [state]);
  useEffect(() => void (_queue.current = queue), [queue]);
  useEffect(() => void (_progress.current = progress), [progress]);
  useEffect(() => void (_sleepTime.current = sleepTime), [sleepTime]);

  useEffect(() => {
    ctx.current = new AudioContext({ latencyHint: "interactive" });
    source.current = ctx.current.createMediaElementSource(audioRef.current!);

    EQ.current = EqNodes(ctx.current);
    CF.current = CrossFeed(ctx.current);

    (RG.current = ctx.current.createGain()).gain.value = 1;
    (LG.current = ctx.current.createGain()).gain.value = 1;

    (analyserLeft.current = ctx.current.createAnalyser()).fftSize = 2048;
    (analyserRight.current = ctx.current.createAnalyser()).fftSize = 2048;
    (analyserOverall.current = ctx.current.createAnalyser()).fftSize = 2048;

    (PG.current = ctx.current.createGain()).gain.value = dbToGain(volume.volume);

    source.current.connect(EQ.current.initialEQNode);

    EQ.current!.finalEQNode.connect(CF.current!.splitter);
    CF.current!.merger.connect(PG.current!);

    const merger = ctx.current.createChannelMerger(2);
    const splitter = ctx.current.createChannelSplitter(2);

    PG.current.connect(analyserOverall.current);
    PG.current.connect(splitter);

    splitter.connect(LG.current, 0);
    splitter.connect(RG.current, 1);

    LG.current.connect(analyserLeft.current);
    RG.current.connect(analyserRight.current);

    LG.current.connect(merger, 0, 0);
    RG.current.connect(merger, 0, 1);

    merger.connect(ctx.current.destination);
  }, []);

  useEffect(() => {
    navigator.mediaSession.setActionHandler("play", resume);
    navigator.mediaSession.setActionHandler("pause", pause);
    navigator.mediaSession.setActionHandler("nexttrack", skip);
    navigator.mediaSession.setActionHandler("previoustrack", prev);
  }, []);

  useEffect(() => {
    PG.current!.gain.value = volume.muted ? 0 : Math.pow(volume.volume / 100, 2);
    RG.current!.gain.value = volume.right / 100;
    LG.current!.gain.value = volume.left / 100;
    localStorage.setItem("volume", JSON.stringify(volume));
  }, [volume]);

  useEffect(() => {
    localStorage.setItem("crossfeed", JSON.stringify(crossfeed));
    CF.current!.cross.left.gain.value = crossfeed.enabled ? crossfeed.amount / 100 : 0;
    CF.current!.cross.right.gain.value = crossfeed.enabled ? crossfeed.amount / 100 : 0;
    CF.current!.lowpass.left.frequency.value = crossfeed.enabled ? crossfeed.frequency : 0;
    CF.current!.lowpass.right.frequency.value = crossfeed.enabled ? crossfeed.frequency : 0;
  }, [crossfeed]);

  useEffect(() => {
    safeAwait((async () => EQ.current?.finalEQNode.disconnect())());
    safeAwait((async () => CF.current?.merger.disconnect())());

    if (state.current?.channels !== 2) return void EQ.current!.finalEQNode.connect(PG.current!);

    EQ.current!.finalEQNode.connect(CF.current!.splitter);
    CF.current!.merger.connect(PG.current!);
  }, [state.current?.channels]);

  useEffect(() => {
    localStorage.setItem("equalizer", JSON.stringify(equalizer));
    EQ.current!.equalizerNodes.forEach((n, i) => (n.gain.value = equalizer.enabled ? equalizer.gains[i]! * equalizer.multiplier : 0));
  }, [equalizer]);

  useEffect(
    () =>
      audioRef.current!.addEventListener("timeupdate", () => {
        if (!_sleepTime.current) return;
        if (Date.now() < _sleepTime.current) return;
        (Date.now() - _sleepTime.current < 2000 && pause(), setSleepTime(0));
      }),
    [],
  );

  useEffect(() => setState((s) => ({ ...s, current: queue[index] || null })), [queue, index]);

  useEffect(() => {
    audioRef.current!.addEventListener("ended", () => (_state.current.loop ? resume() : skip()));
    audioRef.current!.addEventListener("play", () => setState((_) => ({ ..._, isPlaying: true })));
    audioRef.current!.addEventListener("pause", () => setState((_) => ({ ..._, isPlaying: false })));
    audioRef.current!.addEventListener("timeupdate", () => setProgress(Math.floor(audioRef.current!.currentTime || 0)));
    audioRef.current!.addEventListener("loadedmetadata", () => setState((_) => ({ ..._, duration: Math.floor(audioRef.current!.duration) })));
  }, []);

  useEffect(() => {
    (async () => {
      audioRef.current!.src = "";
      if (!state.current?.path) return;
      // prettier-ignore
      const artworkUrl = URL.createObjectURL(await fetch(state.current.thumb).catch(() => fetch("./logo.png")).then(r => r.blob()));
      navigator.mediaSession.metadata = new MediaMetadata({ title: state.current.title, album: state.current.album, artist: state.current.artists.join(", "), artwork: [{ src: artworkUrl }] });
      const res = await window.api.transcode(state.current.path);
      if (!res.success) return setError(res.data);
      audioRef.current!.src = res.data;
      await audioRef.current!.play();
    })();
  }, [state.current?.path]);

  useEffect(() => setAnalyzer({ left: analyserLeft.current!, right: analyserRight.current!, overall: analyserOverall.current! }), []);

  useEffect(() => setMethods({ pause, resume, clearQueue, enqueue, seekForward, seekBackward, seekTo, jumpTo, skip, prev, destroy }), []);

  useEffect(() => {
    setInterval(() => {
      if (!_state.current.current) return window.api.setActivity();

      window.api.setActivity({
        title: _state.current.current.title,
        thumbnail: _state.current.current?.thumb,
        start: Date.now() - _progress.current * 1000,
        album: `Album - ${_state.current.current.album}`,
        artist: `Artist/s - ${_state.current.current.artists.join(", ")}`,
        end: Date.now() - _progress.current * 1000 + (_state.current.isPlaying ? _state.current.current!.duration * 1000 : 0),
      });
    }, 2500);
  }, []);

  return (
    <>
      <audio ref={audioRef} crossOrigin="anonymous" id="audio" />
      <Modal open={!!error} setOpen={() => setError("")} className="z-100 bg-(--hover-color)/45 text-(--text-color)">
        <div className="flex h-full w-full flex-col gap-2">
          <div className="mt-1 mb-2 text-sm font-bold">Playback failed ! Something went wrong !!!</div>
          <div className="text-xs">{error}</div>

          <div className="mt-2 flex flex-row items-end justify-end">
            <button
              children="Close and play next"
              onClick={() => (setError(""), skip())}
              className="flex h-fit w-fit cursor-pointer flex-row items-center justify-center gap-1 rounded-sm border-2 border-[#00ff4088] bg-[#00ff402f] px-2 pt-0.5 pb-1 text-xs text-nowrap backdrop-blur-2xl transition-all duration-100 active:scale-95"
            />
          </div>
        </div>
      </Modal>
    </>
  );
}
