// 채팅 영상 줄이기: 폰에서 긴 쪽 1280px MP4(H.264)로 바꿔 45MB 안에 맞춤. 영상을 보낼 때만 불러와요
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, MP4, QTFF, WEBM, MATROSKA, CanvasSink } from './vendor/mediabunny.js';

export const MAX_SEC = 600, TARGET = 40 * 1024 * 1024;
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const fail = (code) => Object.assign(new Error(code), { video: code });

async function poster(track, sec) {
  try {
    const sink = new CanvasSink(track, { width: even(await track.getDisplayWidth() * Math.min(1, 480 / Math.max(await track.getDisplayWidth(), await track.getDisplayHeight()))) });
    const f = await sink.getCanvas(Math.min(0.5, sec / 2)) || await sink.getCanvas(await track.getFirstTimestamp()); if (!f) return null;
    const cv = document.createElement('canvas'); cv.width = f.canvas.width; cv.height = f.canvas.height; cv.getContext('2d').drawImage(f.canvas, 0, 0);
    return await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.75));
  } catch (e) { return null; }
}

// 돌려주는 값: { blob, sec, poster }. onProgress(0~1), signal로 취소
export async function shrinkVideo(file, { onProgress, signal } = {}) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') throw fail('unsupported');
  const stop = () => { if (signal && signal.aborted) throw fail('canceled'); };
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM, MATROSKA] });
  try {
    let track, sec;
    try { track = await input.getPrimaryVideoTrack(); sec = track ? await input.computeDuration() : 0; } catch (e) { throw fail('unreadable'); }
    if (!track) throw fail('unreadable');
    if (sec > MAX_SEC + 1) throw Object.assign(fail('too_long'), { sec });
    stop();
    const w = await track.getDisplayWidth(), h = await track.getDisplayHeight(), audio = await input.getPrimaryAudioTrack();
    const srcRate = file.size * 8 / Math.max(1, sec);
    // 짧으면 선명하게(1.8Mbps), 길면 40MB에 들어가게 낮춤. 원본보다 높이지는 않음
    const rate = Math.round(Math.max(250000, Math.min(1800000, TARGET * 8 / Math.max(1, sec) - 110000, srcRate)));
    const side = rate < 900000 ? 960 : 1280, k = Math.min(1, side / Math.max(w, h));
    const small = k === 1 && srcRate < 2500000 && await track.getCodec() === 'avc'; // 이미 작은 영상은 화질을 건드리지 않음
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const conv = await Conversion.init({
      input, output, tracks: 'primary', showWarnings: false, tags: {}, // 찍은 곳 같은 정보는 빼고 보냄
      video: small ? {} : { codec: 'avc', width: even(w * k), height: even(h * k), fit: 'fill', bitrate: rate, frameRate: 30, keyFrameInterval: 2, allowTransformationMetadata: false },
      audio: { codec: 'aac', ...(audio && await audio.getCodec() === 'aac' ? {} : { bitrate: 96000 }) },
    });
    const lost = conv.discardedTracks.map((d) => d.track.type);
    if (!conv.isValid || lost.includes('video') || (audio && lost.includes('audio'))) throw fail('unsupported');
    conv.onProgress = (p) => { if (onProgress) onProgress(Math.min(1, p)); };
    const cancel = () => { conv.cancel().catch(() => {}); };
    if (signal) signal.addEventListener('abort', cancel);
    try { stop(); await conv.execute(); } catch (e) { stop(); throw e.video ? e : fail('unsupported'); } finally { if (signal) signal.removeEventListener('abort', cancel); }
    const pic = await poster(track, sec); stop();
    return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), sec: Math.max(1, Math.round(sec)), poster: pic };
  } finally { if (input.dispose) input.dispose(); }
}
