import { useEffect, useState } from 'react'
import { SERVER_URL } from './socket'

// Spoken announcements. A line made only of known Ulti words ("Passz",
// "Kontra: Parti", "Makk ulti"…) is played from recorded clips in
// public/sounds/hu (one per word, see PHRASES); anything else — or every line,
// if the player picked a system voice — goes through the browser's
// SpeechSynthesis. Settings are kept per device in localStorage['ulti:voice'];
// nothing plays before the first user gesture (browser autoplay rules) and
// lines are queued so quick successive actions don't talk over each other.
// A signed-in player may upload their own clip per word (profile → Saját
// hangok, server/src/sounds.js); everyone at the table hears it in place of
// the default when that player speaks, unless they switch `others` off.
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
}
// Clip name → how it is shown in the profile's sound list.
// (Spelled out: PHRASES lists '20'/'40' first, as JS orders integer keys first.)
export const CLIP_LABELS = {
  passz: 'Passz', mehet: 'Mehet', felveszem_a_talont: 'Felveszem a talont', bemondom: 'Bemondom',
  jelentes: 'Jelentés', husz: 'Húsz (20)', negyven: 'Negyven (40)', adu: 'Adu', ellen: 'Ellen', teritett: 'Terített',
  kontra: 'Kontra', rekontra: 'Rekontra', szubkontra: 'Szubkontra', mordkontra: 'Mordkontra',
  hirskontra: 'Hirskontra', fedaksari: 'Fedáksári',
  parti: 'Parti', ulti: 'Ulti', negy_asz: 'Négy ász', negyven_szaz: '40-100', husz_szaz: '20-100',
  durchmars: 'Durchmars', betli: 'Betli', piros: 'Piros', makk: 'Makk', zold: 'Zöld', tok: 'Tök',
}

export const defaultClipUrl = (key) => `${CLIP_DIR}/${key}.mp3`
export const customClipUrl = (userId, key, version) => `${SERVER_URL}/sounds/${userId}/${key}?v=${version}`

const DEFAULTS = { muted: false, volume: 0.8, self: false, others: true, voiceURI: '' }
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

// `custom` = the speaker's uploaded sounds: { userId, sounds: { key: version } }.
export function speak(text, lang = 'hu', { force = false, custom = null } = {}) {
  const s = getVoiceSettings()
  const line = speechText(text)
  if (!line || typeof window === 'undefined' || (s.muted && !force) || (!force && !isUnlocked())) return
  const keys = clipKeys(line)
  const own = s.others && custom?.sounds && keys ? custom.sounds : null
  const useOwn = own && keys.some((k) => own[k])
  // A picked system voice reads everything — except a line the speaker recorded.
  const clips = keys && (!s.voiceURI || useOwn)
    ? keys.map((k) => (useOwn && own[k] ? customClipUrl(custom.userId, k, own[k]) : defaultClipUrl(k)))
    : null
  queue.push({ line, lang, clips })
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
  watchdog = setTimeout(done, item.clips ? 1000 + item.clips.length * 3500 : 2500 + item.line.length * 120)
  if (item.clips) playClips(item.clips, volume, done)
  else speakSystem(item, s, volume, done)
}

// Play clips one after the other; a clip that fails to load is skipped.
let current = null
function playClips(urls, volume, done) {
  const [url, ...rest] = urls
  if (!url) { done(); return }
  const audio = new Audio(url)
  current = audio
  audio.volume = volume
  audio.onended = () => playClips(rest, volume, done)
  audio.onerror = () => playClips(rest, volume, done)
  audio.play().catch(() => {}) // a load failure lands in onerror; autoplay refusal → watchdog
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
