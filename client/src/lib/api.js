// All requests are same-origin (Vite proxy in dev). The session and guest-cart cookies are httpOnly,
// so no credential ever lives in JavaScript-accessible storage. The custom header is the CSRF guard.
// Public catalogue reads are cached at the CDN for ~30s. Staff (who are editing that very content), and anyone for two minutes after they
// changed something, must never be shown the cached copy, so those reads carry a unique ?_= which the server never caches.
const CACHED_READ = /^\/(store|categories|collections(\/[a-z0-9-]+)?|products(\/[a-z0-9-]+)?|reviews)(\?|$)/;
const wantsFresh = () => typeof window !== 'undefined' && (window.__fresh || Date.now() < (window.__freshUntil || 0));

export async function api(path, opts = {}) {
  let r;
  const reading = !opts.method || opts.method === 'GET';
  if (reading && CACHED_READ.test(path) && wantsFresh()) { path += (path.includes('?') ? '&' : '?') + '_=' + Date.now(); if (typeof window !== 'undefined' && window.__pre) delete window.__pre[path] }
  // The page shell already started the homepage reads (see index.html); take that response once instead of asking again.
  const pre = !opts.method && !opts.body && typeof window !== 'undefined' && window.__pre?.[path];
  if (pre) { delete window.__pre[path]; r = await pre; if (r && !r.ok) r = null }
  try { if (!r) r = await fetch('/api' + path, {
    ...opts,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dhanya' },
    body: opts.body && JSON.stringify(opts.body),
  }) } catch { throw Object.assign(new Error('Cannot reach the server. Check your connection and try again.'), { status: 0 }) }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.issues?.[0]?.message || d.error || (r.status >= 500 ? `The server had a problem (error ${r.status}). Check /api/health on this site.` : r.status === 404 ? 'The server API was not found (404). The site may not be deployed with its API.' : `Request failed (${r.status})`)), { status: r.status, code: d.code, issues: d.issues });
  // only staff edit the catalogue; a shopper's bag or review never changes it, so their reads stay on the CDN copy
  if (!reading && typeof window !== 'undefined' && window.__fresh) window.__freshUntil = Date.now() + 120000;
  return d;
}

// GET with automatic retries for network failures and 5xx: a serverless database that was idle can take a few seconds to wake.
export async function apiRetry(path, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await api(path) } catch (e) {
      if (i >= tries || !(e.status === 0 || e.status >= 500)) throw e;
      await new Promise(r => setTimeout(r, 800 * i));
    }
  }
}

// Uploads are stored inside the database, whose plan has little storage (it pauses when full), so everything is kept small.
const LIMIT = 245 * 1024; // the API refuses photos over 250 KB
const TARGET = 24 * 1024; // photos are shrunk to about this size before upload (keeps the free database small)
const MAX_PICK = 25 * 1024 * 1024; // bigger originals are refused with a clear message
const MAX_SIDE = 720; // longest side in pixels

// The shape each kind of photo is shown in on the website (width / height). Photos are cropped to it on upload so every card lines up.
export const RATIO = { product: 3 / 4, cover: 3 / 4 };

// Shrinks photos in the browser before upload to WebP (keeps transparency) of about 24 KB, stepping the quality down and,
// if that is not enough, the size too. With a ratio, the photo is cropped to that shape first: centred across, and a little
// towards the top on tall photos (faces and necklines stay in).
async function shrink(file, max = MAX_SIDE, ratio = null) {
  const ok = /^image\/(jpeg|png|webp)$/.test(file.type);
  if (!ok && !/^image\//.test(file.type) && !/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '')) throw new Error('Please choose a photo (JPG, PNG or WebP).');
  if (file.size > MAX_PICK) throw new Error(`That photo is ${(file.size / 1048576).toFixed(1)} MB. The largest photo allowed is ${MAX_PICK / 1048576} MB. Please choose a smaller one.`);
  let bmp; try { bmp = await createImageBitmap(file) } catch { throw new Error('This photo format cannot be read here (iPhone HEIC?). Please choose a JPG, PNG or WebP photo.') }
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (ratio && Math.abs(sw / sh - ratio) > 0.01) {
    if (sw / sh > ratio) { sw = Math.round(sh * ratio); sx = Math.round((bmp.width - sw) / 2) } // too wide: trim both sides equally
    else { sh = Math.round(sw / ratio); sy = Math.round((bmp.height - sh) * 0.3) } // too tall: trim more from the bottom than the top
  }
  const cropped = sw !== bmp.width || sh !== bmp.height;
  let scale = Math.min(1, max / Math.max(sw, sh));
  if (ok && !cropped && scale === 1 && file.size <= TARGET) return file;
  const c = document.createElement('canvas');
  const toBlob = (type, q) => new Promise(r => c.toBlob(r, type, q));
  let blob = null;
  for (let pass = 0; pass < 4; pass++) { // each pass draws a little smaller if the quality steps were not enough
    c.width = Math.max(1, Math.round(sw * scale)); c.height = Math.max(1, Math.round(sh * scale));
    c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
    for (const q of [0.7, 0.62, 0.55, 0.48, 0.42]) {
      blob = await toBlob('image/webp', q);
      if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', q); // browsers without WebP encoding
      if (blob.size <= TARGET) break;
    }
    if (blob.size <= TARGET) break;
    scale *= 0.8;
  }
  if (blob.size > LIMIT) throw new Error('That image is too large even after shrinking. Try a smaller one.');
  return blob;
}

// Videos are re-encoded in the browser to a small clip before upload: at most 20 seconds, 360 px on the long side and a
// low bit rate, which keeps a reel around 200 to 350 KB. Clips already small enough are uploaded as they are.
const VIDEO_LIMIT = 1.45 * 1024 * 1024, VIDEO_SECONDS = 20, VIDEO_SIDE = 360;
export async function compressVideo(file, onProgress) {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('This video cannot be read here. Please choose an MP4 or WebM file.')) });
    const secs = Number.isFinite(v.duration) && v.duration > 0 ? Math.min(VIDEO_SECONDS, v.duration) : VIDEO_SECONDS;
    if (file.size <= 0.25 * 1024 * 1024 && (v.duration || 0) <= VIDEO_SECONDS + 0.5) return file;
    if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) throw new Error('This browser cannot shrink videos. Use Chrome or Edge, or keep the clip under 1 MB.');
    // MP4 (H.264) first: it plays on every phone, iPhones included; WebM only where the browser cannot record MP4
    const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const type = types.find(t => MediaRecorder.isTypeSupported(t)); if (!type) throw new Error('This browser cannot shrink videos. Use Chrome or Edge.');
    const k = Math.min(1, VIDEO_SIDE / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k / 2) * 2; c.height = Math.round(v.videoHeight * k / 2) * 2;
    const g = c.getContext('2d');
    v.muted = false; v.volume = 0; // the sound track is only passed on while the element is not muted
    // start playing first and wait until frames really flow, then jump back to the start: recording a clip that is
    // still buffering gives a black or frozen opening
    await v.play().catch(async () => { v.muted = true; await v.play() }); // sound needs a recent tap; without it the clip is kept silent
    await new Promise(ok => { const t0 = performance.now(); const w = () => (v.currentTime > 0.15 || performance.now() - t0 > 8000 ? ok() : setTimeout(w, 30)); w() });
    v.currentTime = 0; await new Promise(ok => { v.onseeked = ok; setTimeout(ok, 1500) });
    g.drawImage(v, 0, 0, c.width, c.height); // the first frame is on the canvas before the capture and recording start (else the clip opens black or late)
    const stream = c.captureStream(20);
    // keep the sound (quietly encoded) when the browser can hand it over
    try { const src = v.captureStream ? v.captureStream() : v.mozCaptureStream?.(); src?.getAudioTracks().forEach(t => stream.addTrack(t)) } catch { /* silent clip */ }
    const bits = Math.max(80000, Math.min(110000, Math.floor((VIDEO_LIMIT * 8 * 0.8) / secs) - 24000));
    // a full picture every 2 s, so a low bit rate never smears one bad frame across the clip
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bits, audioBitsPerSecond: 24000, videoKeyFrameIntervalDuration: 2000 });
    const parts = []; rec.ondataavailable = e => e.data.size && parts.push(e.data);
    const done = new Promise(ok => { rec.onstop = ok });
    rec.start(1000); g.drawImage(v, 0, 0, c.width, c.height); // a frame at time 0, so the picture starts with the sound
    // draw frames on a steady timer until the clip ends, reaches 30 s, or (safety) runs well past its length
    await new Promise(ok => {
      const t0 = performance.now(), stop = () => { clearInterval(timer); v.onended = null; ok() };
      const timer = setInterval(() => {
        g.drawImage(v, 0, 0, c.width, c.height); onProgress?.(Math.min(1, v.currentTime / secs));
        if (v.ended || v.currentTime >= secs || performance.now() - t0 > (secs * 1.5 + 5) * 1000) stop();
      }, 1000 / 20);
      v.onended = stop;
    });
    v.pause(); rec.stop(); await done; stream.getTracks().forEach(t => t.stop());
    const out = new Blob(parts, { type: type.split(';')[0] });
    if (out.size > VIDEO_LIMIT) throw new Error(`Even after shrinking this video is ${(out.size / 1048576).toFixed(1)} MB. Please trim it to a shorter clip.`);
    return out;
  } finally { URL.revokeObjectURL(url) }
}

// Admin: uploads one image and returns { id, url, bytes }.
// ratio (optional): crop to that width / height first (see RATIO).
export async function uploadImage(file, ratio = null) {
  const blob = await shrink(file, MAX_SIDE, ratio);
  const r = await fetch('/api/admin/media?name=' + encodeURIComponent(file.name || 'image'), {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': blob.type, 'X-Requested-With': 'dhanya' }, body: blob,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Upload failed');
  return d;
}

// Admin: uploads an image OR a video (shrunk first, see compressVideo) and returns { id, url, bytes, video }.
export async function uploadMedia(file, onProgress) {
  if (!/^video\//.test(file.type)) return { ...(await uploadImage(file)), video: false }; // any phone video (MP4, MOV, WebM): it is re-encoded first
  const clip = await compressVideo(file, onProgress);
  const r = await fetch('/api/admin/media?name=' + encodeURIComponent(file.name || 'video'), {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': clip.type, 'X-Requested-With': 'dhanya' }, body: clip,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Upload failed');
  return { ...d, video: true };
}
