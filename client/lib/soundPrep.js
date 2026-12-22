// Custom-sound preparation in the browser: any recording or audio file the
// browser can play → mono 22.05 kHz, silence trimmed and loudness levelled
// (the same steps the server repeats in server/src/sounds.js `tidy`), as a
// 16-bit PCM WAV — what you preview is what gets saved.
export const RATE = 22050
export const MAX_SECONDS = 3
export const MAX_FILE_BYTES = 1024 * 1024
export const RECORD_MS = 3500 // a little over the limit: the silence before you speak is trimmed

export const canRecord = () =>
  typeof window !== 'undefined' && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia

async function decode(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext
  const ctx = new Ctx()
  let decoded
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer())
  } finally {
    ctx.close()
  }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE)
  const src = off.createBufferSource()
  src.buffer = decoded
  src.connect(off.destination)
  src.start()
  return (await off.startRendering()).getChannelData(0)
}

// Mirror of the server's tidy(): cut the silence around the sound (keeping a
// short lead-in/out) and level it without clipping or boosting plain noise.
function tidy(pcm) {
  let peak = 0
  for (const v of pcm) peak = Math.max(peak, Math.abs(v))
  const threshold = Math.max(400 / 32768, peak * 0.06)
  let a = 0
  let b = pcm.length - 1
  while (a < pcm.length && Math.abs(pcm[a]) < threshold) a++
  while (b > a && Math.abs(pcm[b]) < threshold) b--
  if (a >= b) return null
  const out = pcm.slice(Math.max(0, a - Math.round(RATE * 0.03)), Math.min(pcm.length, b + Math.round(RATE * 0.08)))
  let sum = 0
  for (const v of out) sum += v * v
  const gain = Math.min((4100 / 32768) / Math.sqrt(sum / out.length), 0.95 / peak, 8)
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i] * gain))
  return out
}

function wav(pcm) {
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2))
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE')
  str(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true)
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true)
  str(36, 'data'); out.setUint32(40, pcm.length * 2, true)
  pcm.forEach((v, i) => out.setInt16(44 + i * 2, Math.round(v * 0x7fff), true))
  return out.buffer
}

// Blob → { wav, url, duration, error } — `error` (a UI string) when it can't be
// used: undecodable, silent, or still too long after trimming. `url` previews it.
export async function prepareClip(blob) {
  let pcm
  try {
    pcm = await decode(blob)
  } catch {
    return { error: 'Ezt a hangfájlt a böngésző nem tudja lejátszani' }
  }
  const clip = tidy(pcm)
  if (!clip) return { error: 'A felvétel üres — nem hallatszik semmi' }
  const duration = clip.length / RATE
  const data = wav(clip)
  const url = URL.createObjectURL(new Blob([data], { type: 'audio/wav' }))
  if (duration > MAX_SECONDS) return { url, duration, error: 'A hang legfeljebb 3 másodperc lehet' }
  return { wav: data, url, duration }
}

// One microphone stream reused for several takes (one permission prompt).
// take() resolves with the recorded Blob when stop() is called or after RECORD_MS.
export async function openMic() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  let current = null
  return {
    take() {
      const mr = new MediaRecorder(stream)
      const chunks = []
      current = mr
      return new Promise((resolve) => {
        mr.ondataavailable = (e) => e.data.size && chunks.push(e.data)
        mr.onstop = () => {
          clearTimeout(timer)
          if (current === mr) current = null
          resolve(new Blob(chunks, { type: mr.mimeType }))
        }
        const timer = setTimeout(() => mr.state === 'recording' && mr.stop(), RECORD_MS)
        mr.start()
      })
    },
    stop() {
      if (current && current.state === 'recording') current.stop()
    },
    close() {
      this.stop()
      stream.getTracks().forEach((tr) => tr.stop())
    },
  }
}

let preview = null
export function playUrl(url) {
  if (preview) preview.pause()
  preview = new Audio(url)
  preview.play().catch(() => {})
}
