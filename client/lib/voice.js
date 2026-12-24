import { useEffect, useState } from 'react'

// Spoken announcements. A line made only of known Ulti words ("Passz",
// "Kontra: Parti", "Makk ulti"…) is played from recorded clips in
// public/sounds/hu (one per word, see PHRASES); anything else — or every line,
// if the player picked a system voice — goes through the browser's
// SpeechSynthesis. Settings are kept per device in localStorage['ulti:voice'];
// nothing plays before the first user gesture (browser autoplay rules) and
// lines are queued so quick successive actions don't talk over each other.
const KEY = 'ulti:voice'
const CLIP_DIR = '/sounds/hu'

// Spoken word/phrase (lower case) → clip file name in CLIP_DIR.
export const PHRASES = {
  passz: 'passz', mehet: 'mehet', 'felveszem a talont': 'felveszem_a_talont', bemondom: 'bemondom',
  jelentés: 'jelentes', 20: 'husz', 40: 'negyven', adu: 'adu', ellen: 'ellen', terített: 'teritett',
  kontra: 'kontra', rekontra: 'rekontra', szubkontra: 'szubkontra', mordkontra: 'mordkontra',
  hirskontra: 'hirskontra', fedáksári: 'fedaksari',
  parti: 'parti', ulti: 'ulti', 'négy ász': 'negy_asz', '40-100': 'negyven_szaz', '20-100': 'husz_szaz',
  durchmars: 'durchmars', betli: 'betli',
  piros: 'piros', makk: 'makk', zöld: 'zold', tök: 'tok',
  hozzámondok: 'hozzamondok', egy: 'egy', és: 'es', ultit: 'ultit', 'négy ászt': 'negy_aszt',
  '40-100-at': 'negyven_szazat', '20-100-at': 'husz_szazat', durchmarsot: 'durchmarsot',
}
const DEFAULTS = { muted: false, volume: 0.8, self: false, voiceURI: '' }
const MAX_QUEUE = 3 // older lines are dropped when the table moves faster than speech

const listeners = new Set()
let settings = null
let unlocked = false
let queue = []
let speaking = false
let watchdog = null
let gen = 0 // bumped by stopSpeech so a cancelled line can't advance the queue

export const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window

export function getVoiceSettings() {
  if (settings) return settings
  settings = { ...DEFAULTS }
  if (typeof window !== 'undefined') {
    try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY)) || {}) } catch { /* keep defaults */ }
  }
  return settings
}

export function setVoiceSettings(patch) {
  settings = { ...getVoiceSettings(), ...patch }
  try { localStorage.setItem(KEY, JSON.stringify(settings)) } catch { /* private mode */ }
  if (settings.muted) stopSpeech()
  listeners.forEach((fn) => fn(settings))
}

export function useVoiceSettings() {
  const [s, setS] = useState(DEFAULTS)
  useEffect(() => {
    setS(getVoiceSettings())
    listeners.add(setS)
    return () => listeners.delete(setS)
  }, [])
  return s
}

// The system voices, refreshed when the browser finishes loading them.
export function useVoices() {
  const [voices, setVoices] = useState([])
  useEffect(() => {
    if (!supported()) return
    const load = () => setVoices(window.speechSynthesis.getVoices())
    load()
    window.speechSynthesis.addEventListener('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load)
  }, [])
  return voices
}

// Browsers block speech until the page has had a user gesture. Until then
// announcements are skipped (not queued, so no stale backlog bursts out).
function isUnlocked() {
  if (unlocked) return true
  if (typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive) unlocked = true
  return unlocked
}
if (typeof window !== 'undefined') {
  const unlock = () => {
    unlocked = true
    window.removeEventListener('pointerdown', unlock, true)
    window.removeEventListener('keydown', unlock, true)
  }
  window.addEventListener('pointerdown', unlock, true)
  window.addEventListener('keydown', unlock, true)
}

// UI language → speech language. Hungarian prefers a hu-HU voice.
const SPEECH_LANG = { hu: 'hu-HU', en: 'en-US' }

// The picked voice wins while it suits the UI language (or no voice does);
// otherwise the first voice for the language, local ones preferred.
export function pickVoice(voices, lang, voiceURI) {
  const prefix = lang.toLowerCase()
  const matching = voices.filter((v) => v.lang?.toLowerCase().startsWith(prefix))
  const chosen = voiceURI && voices.find((v) => v.voiceURI === voiceURI)
  if (chosen && (matching.includes(chosen) || !matching.length)) return chosen
  return matching.find((v) => v.localService) || matching[0] || null
}

// Announcement text → something a voice reads naturally. A trailing suit in
// brackets moves to the front, as players say it: "Ulti (Makk)" → "Makk Ulti".
export function speechText(text) {
  return String(text || '')
    .replace(/([^:·\s][^:·]*?) \(([^)]+)\)/g, (m, what, suit) => `${suit} ${what}`)
    .replace(/\s*[·—+]\s*/g, ', ')
    .replace(/×\s*(\d+)/g, '$1×')
    .replace(/\s+/g, ' ')
    .trim()
}

// The clip names for a line, or null when some word has no clip.
export function clipKeys(line) {
  const words = line.toLowerCase().split(/[\s,:]+/).filter(Boolean)
  const keys = []
  for (let i = 0; i < words.length;) {
    let n = 3
    for (; n > 0; n--) {
      const key = PHRASES[words.slice(i, i + n).join(' ')]
      if (key && i + n <= words.length) { keys.push(key); break }
    }
    if (!n) return null
    i += n
  }
  return keys.length ? keys : null
}

export function speak(text, lang = 'hu', { force = false } = {}) {
  const s = getVoiceSettings()
  const line = speechText(text)
  if (!line || typeof window === 'undefined' || (s.muted && !force) || (!force && !isUnlocked())) return
  queue.push({ line, lang, clips: s.voiceURI ? null : clipKeys(line) })
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE)
  if (!speaking) next()
}

function next() {
  clearTimeout(watchdog)
  const item = queue.shift()
  if (!item) { speaking = false; return }
  speaking = true
  const s = getVoiceSettings()
  const volume = Math.max(0, Math.min(1, Number(s.volume)))
  const mine = gen
  let finished = false
  const done = () => {
    if (finished || mine !== gen) return
    finished = true
    current = null
    next()
  }
  // Some engines never report the end; don't let one stuck line block the rest.
  watchdog = setTimeout(done, 2500 + item.line.length * 120)
  if (item.clips) playClips(item.clips, volume, done)
  else speakSystem(item, s, volume, done)
}

// Play clips one after the other; a failed clip (missing file, autoplay
// refusal) just ends the line.
let current = null
function playClips(keys, volume, done) {
  const [key, ...rest] = keys
  if (!key) { done(); return }
  const audio = new Audio(`${CLIP_DIR}/${key}.mp3`)
  current = audio
  audio.volume = volume
  audio.onended = () => playClips(rest, volume, done)
  audio.onerror = done
  audio.play().catch(done)
}

function speakSystem(item, s, volume, done) {
  if (!supported()) { done(); return }
  const u = new SpeechSynthesisUtterance(item.line)
  const voice = pickVoice(window.speechSynthesis.getVoices(), item.lang, s.voiceURI)
  if (voice) { u.voice = voice; u.lang = voice.lang } else u.lang = SPEECH_LANG[item.lang] || item.lang
  u.volume = volume
  u.rate = 1.05
  u.onend = done
  u.onerror = done
  window.speechSynthesis.speak(u)
}

export function stopSpeech() {
  gen++
  queue = []
  speaking = false
  clearTimeout(watchdog)
  if (current) { current.pause(); current = null }
  if (supported()) window.speechSynthesis.cancel()
}
