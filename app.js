import qrcode from './vendor/qrcode.mjs'
import { DECK, DECK_SIZE, FAMILIES, deckById, shuffled, pickFreshDiagnosis } from './diagnosis.js?v=3'

/* ------------------------------------------------------------------ */
/* constants and small helpers                                         */
/* ------------------------------------------------------------------ */

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_PLAYERS = 20
const STALE_MS = 60000
const PING_MS = 4000
const SNAP_MS = 200
const HEARTBEAT_MS = 900
const DISCONNECT_MS = 15000
const HOST_GONE_MS = 30000
const GUESS_VOTE_MS = 30000
const BEST_VOTE_MS = 30000

const app = document.getElementById('app')
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const $ = id => document.getElementById(id)

let session = null
let hostTimer = null
let uiTimer = null
let lastRenderKey = ''
let toastTimer = null

/* ------------------------------------------------------------------ */
/* name, room code, saved identity                                     */
/* ------------------------------------------------------------------ */

function toast(msg) {
  const el = $('toast')
  if (!el) return
  el.textContent = msg
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { el.hidden = true }, 2600)
}

function genCode() {
  let out = ''
  for (let i = 0; i < 6; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
  return out
}
function roomUrl(code) {
  return location.origin + location.pathname + '?room=' + encodeURIComponent(code)
}
function saveName(name) { try { localStorage.setItem('psychiatrist-name', name) } catch (e) {} }
function loadName() { try { return localStorage.getItem('psychiatrist-name') || '' } catch (e) { return '' } }
function playerKey(code) { return 'psychiatrist-player-' + String(code).toUpperCase() }
function loadPlayerRecord(code) {
  try {
    const rec = JSON.parse(localStorage.getItem(playerKey(code)) || 'null')
    return rec && typeof rec.id === 'string' && rec.id ? rec : null
  } catch (e) { return null }
}
function savePlayerRecord(code, name, id) {
  try { localStorage.setItem(playerKey(code), JSON.stringify({ name, id, at: Date.now() })) } catch (e) {}
}
function fmtTime(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
function genId() {
  return 'p' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
}

/* ------------------------------------------------------------------ */
/* home                                                                */
/* ------------------------------------------------------------------ */

function renderHome() {
  document.body.classList.remove('in-room')
  closeScanner(); closeGuessPicker(); closeQrModal()
  if (hostTimer) { clearInterval(hostTimer); hostTimer = null }
  const prefill = (new URLSearchParams(location.search).get('room') || '').toUpperCase()
  lastRenderKey = 'home'
  app.innerHTML = `
    <div class="screen home">
      <div class="brand">
        <div class="mark">🛋️</div>
        <div class="kicker">A party game for 2 to 20 players</div>
        <h1>Psychiatrist</h1>
        <p>One of you is the psychiatrist. Everyone else shares the same ridiculous diagnosis, and the psychiatrist has to work out what it is in as few questions as possible.</p>
      </div>
      <div class="panel">
        <div class="field">
          <label for="name">Your name</label>
          <input id="name" type="text" maxlength="24" autocomplete="nickname" placeholder="e.g. Alex" value="${esc(loadName())}">
        </div>
        <div class="divider">Join a room</div>
        <div class="field">
          <label for="code">Room code</label>
          <input id="code" class="code" type="text" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABC123" value="${esc(prefill)}">
        </div>
        <button class="btn primary big" data-action="join-room">Join room</button>
        <button class="btn big" data-action="scan-qr">📷 Scan QR code</button>
        <p class="hint">Point your camera at the host’s screen.</p>
      </div>
      <div class="panel host-panel">
        <div class="divider">Hosting?</div>
        <button class="btn accent big" data-action="create-room">Start a room</button>
        <p class="hint">The host keeps the room open and also plays. Closing the host tab ends the session for everyone.</p>
      </div>
    </div>`
  const nameEl = $('name'), codeEl = $('code')
  if (prefill) codeEl.focus(); else nameEl.focus()
  codeEl.addEventListener('keydown', e => { if (e.key === 'Enter') handleAction('join-room') })
  nameEl.addEventListener('keydown', e => { if (e.key === 'Enter') codeEl.focus() })
}

/* ------------------------------------------------------------------ */
/* QR scanning (same approach as the karaoke room)                     */
/* ------------------------------------------------------------------ */

const scan = { active: false, stream: null, raf: 0, last: 0 }

function codeFromScan(text) {
  const raw = String(text || '').trim()
  if (!raw) return ''
  try {
    const room = new URL(raw, location.href).searchParams.get('room')
    if (room) return room.toUpperCase()
  } catch (e) {}
  const m = raw.match(/[?&]room=([A-Za-z0-9]+)/)
  if (m) return m[1].toUpperCase()
  const plain = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return plain.length >= 4 && plain.length <= 8 ? plain : ''
}

async function openScanner() {
  if (scan.active) return
  if (!window.jsQR) { toast('QR scanning is not available here. Type the room code instead.'); return }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('This browser cannot open the camera. Type the room code instead.'); return
  }
  scan.active = true
  const el = document.createElement('div')
  el.id = 'scanner'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', 'Scan a room QR code')
  el.innerHTML = `
    <video id="scan-video" playsinline muted autoplay></video>
    <div class="scan-overlay">
      <div class="scan-copy"><strong>Scan the host’s QR code</strong><span>Line the code up inside the frame</span></div>
      <div class="scan-frame" aria-hidden="true"></div>
      <button class="btn scan-cancel" data-scan-cancel>Cancel</button>
    </div>
    <canvas id="scan-canvas" hidden></canvas>`
  el.addEventListener('click', e => { if (e.target.closest('[data-scan-cancel]')) closeScanner() })
  document.body.appendChild(el)
  document.body.classList.add('scan-open')
  try {
    scan.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    })
    if (!scan.active) { scan.stream.getTracks().forEach(t => t.stop()); return }
    const video = $('scan-video')
    video.srcObject = scan.stream
    await video.play()
    scan.raf = requestAnimationFrame(scanTick)
  } catch (err) {
    closeScanner()
    toast('Camera not available. Type the room code instead.')
  }
}

function scanTick() {
  if (!scan.active) return
  const now = Date.now()
  if (now - scan.last < 120) { scan.raf = requestAnimationFrame(scanTick); return }
  scan.last = now
  const video = $('scan-video'), canvas = $('scan-canvas')
  if (video && canvas && video.readyState >= 2 && video.videoWidth) {
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const found = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
      const code = found ? codeFromScan(found.data) : ''
      if (code) {
        closeScanner()
        joinRoomAsPlayer({ code })
        return
      }
    }
  }
  scan.raf = requestAnimationFrame(scanTick)
}

function closeScanner() {
  if (!scan.active && !$('scanner')) return
  scan.active = false
  if (scan.raf) { cancelAnimationFrame(scan.raf); scan.raf = 0 }
  if (scan.stream) { try { scan.stream.getTracks().forEach(t => t.stop()) } catch (e) {}; scan.stream = null }
  const el = $('scanner')
  if (el) el.remove()
  document.body.classList.remove('scan-open')
}

/* ------------------------------------------------------------------ */
/* transport: MQTT over secure WebSocket                               */
/* ------------------------------------------------------------------ */

const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
  'wss://broker.hivemq.com:8884/mqtt'
]
const TOPIC_PREFIX = 'openbot-psychiatrist-v1/'

function openRoom(code, forcedId) {
  const topic = TOPIC_PREFIX + code
  const myId = forcedId || genId()
  const handlers = { snap: null, evt: null, int: null, open: null }
  let client = null
  let closed = false
  let brokerIndex = 0
  let connected = false

  function publish(kind, data, to) {
    if (!client || !connected) return
    try { client.publish(topic, JSON.stringify({ k: kind, d: data, to: to || null, from: myId }), { qos: 0 }) } catch (e) {}
  }

  function connectBroker() {
    if (closed) return
    const url = MQTT_BROKERS[brokerIndex % MQTT_BROKERS.length]
    client = mqtt.connect(url, {
      clientId: 'psy-' + myId,
      clean: true,
      keepalive: 30,
      reconnectPeriod: 2000,
      connectTimeout: 7000
    })
    let settled = false
    const failover = setTimeout(() => {
      if (settled || closed) return
      brokerIndex++
      try { client.end(true) } catch (e) {}
      connectBroker()
    }, 9000)
    client.on('connect', () => {
      settled = true
      connected = true
      clearTimeout(failover)
      client.subscribe(topic, { qos: 0 })
      if (handlers.open) handlers.open()
    })
    client.on('close', () => { connected = false })
    client.on('error', () => {})
    client.on('message', (t, payload) => {
      if (t !== topic) return
      let msg
      try { msg = JSON.parse(payload.toString()) } catch (e) { return }
      if (!msg || msg.from === myId) return
      if (msg.to && msg.to !== myId) return
      const h = handlers[msg.k]
      if (h) h(msg.d, msg.from)
    })
  }

  connectBroker()

  return {
    myId,
    sendSnap: (d, to) => publish('snap', d, to),
    onSnap: fn => { handlers.snap = fn },
    sendEvent: (d, to) => publish('evt', d, to),
    onEvent: fn => { handlers.evt = fn },
    sendIntent: (d, to) => publish('int', d, to),
    onIntent: fn => { handlers.int = fn },
    onOpen: fn => { handlers.open = fn },
    close: () => { closed = true; try { client.end(true) } catch (e) {} }
  }
}

/* ------------------------------------------------------------------ */
/* host session and round state machine                                */
/* ------------------------------------------------------------------ */

function newScore() { return { psychiatry: 0, bestPatient: 0 } }
function ensureScore(st, id) {
  if (!st.scores[id]) st.scores[id] = { name: st.players[id]?.name || 'Player', ...newScore() }
  else st.scores[id].name = st.players[id]?.name || st.scores[id].name
  return st.scores[id]
}

function createRoom() {
  const name = ($('name')?.value || '').trim() || 'Host'
  saveName(name)
  const code = genCode()
  const net = openRoom(code)
  const id = net.myId
  session = {
    role: 'host', code, name, net, selfId: id,
    state: null, lastBroadcast: 0, adminOpen: false, lastFeedbackAt: 0, snapRecvAt: performance.now()
  }
  session.state = {
    phase: 'lobby', code, round: 0,
    players: { [id]: { name, connected: true, isHost: true, ready: false, lastSeen: Date.now() } },
    psychiatristId: null, lastPsychiatristId: null,
    diagnosisId: null, usedDiagnoses: [], questionCount: 0, wrongGuesses: 0,
    askedPatientId: null, lastAskedId: null,
    startedAt: 0, stoppedAt: 0,
    guessedId: null, votes: {}, voteDeadline: 0, voteResult: null,
    bestVotes: {}, bestDeadline: 0,
    roundResult: null, history: [], scores: { [id]: { name, ...newScore() } },
    feedback: '', feedbackAt: 0
  }
  net.onIntent((msg, from) => hostIntent(from, msg))
  net.onSnap(() => {})
  net.onOpen(() => { if (session?.role === 'host') broadcast(true) })
  if (hostTimer) clearInterval(hostTimer)
  hostTimer = setInterval(hostTick, 100)
  if (document.body.requestWakeLock) {}
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { if (session) session.wakeLock = l }).catch(() => {}) } catch (e) {}
  history.replaceState(null, '', '?room=' + code)
  render(); broadcast(true)
}

function joinRoomAsPlayer(prefill) {
  const name = (prefill?.name || $('name')?.value || '').trim() || 'Guest'
  const code = (prefill?.code || $('code')?.value || '').trim().toUpperCase()
  if (code.length < 4) { toast('Enter the room code'); return }
  saveName(name)
  const rec = loadPlayerRecord(code)
  const myId = prefill?.id || rec?.id || genId()
  const net = openRoom(code, myId)
  session = {
    role: 'player', code, name, net,
    snap: null, snapRecvAt: 0, joined: false, hostGone: false, full: false,
    retry: null, selfId: net.myId, lastSnapTime: 0, lastNudge: 0,
    lastFeedbackAt: 0, guessSelected: null
  }
  savePlayerRecord(code, name, myId)
  net.onSnap(snap => applySnapshot(snap))
  net.onEvent(evt => {
    if (!evt || session?.role !== 'player') return
    if (evt.kind === 'session_ended') { session.hostGone = true; render() }
    else if (evt.kind === 'room_full') {
      session.full = true
      if (session.retry) { clearInterval(session.retry); session.retry = null }
      render()
    }
  })
  net.onIntent(() => {})
  net.onOpen(() => playerSayHello())
  setTimeout(playerSayHello, 400)
  session.retry = setInterval(() => {
    if (session && session.role === 'player' && !session.joined && !session.hostGone && !session.full) playerSayHello()
  }, 2500)
  session.ping = setInterval(() => {
    if (session?.role === 'player' && !session.hostGone) session.net.sendIntent({ type: 'ping' }, session.hostId)
  }, PING_MS)
  session.watch = setInterval(checkHostAlive, 1000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resumePlayer() })
  window.addEventListener('focus', resumePlayer)
  history.replaceState(null, '', '?room=' + code)
  render()
  toast('Joining room ' + code + '…')
}

function playerSayHello() {
  if (!session || session.role !== 'player') return
  const msg = { type: 'join', name: session.name }
  if (session.hostId) session.net.sendIntent(msg, session.hostId)
  else session.net.sendIntent(msg)
}

function checkHostAlive() {
  if (!session || session.role !== 'player' || session.hostGone) return
  if (document.hidden || !session.joined || !session.lastSnapTime) return
  const stale = Date.now() - session.lastSnapTime
  if (stale < 8000) return
  if (Date.now() - (session.lastNudge || 0) > 2500) { session.lastNudge = Date.now(); playerSayHello() }
  if (stale > HOST_GONE_MS) { session.hostGone = true; render() }
}

function resumePlayer() {
  if (!session || session.role !== 'player' || session.hostGone) return
  session.lastNudge = Date.now()
  playerSayHello()
  checkHostAlive()
}

function applySnapshot(snap) {
  if (!session || session.role !== 'player' || session.full || !snap || typeof snap !== 'object') return
  if (session.hostGone) session.hostGone = false
  const prevPhase = session.snap?.phase
  if (snap.phase === 'diagnosis_vote' && prevPhase !== 'diagnosis_vote') {
    session.myVote = { ...(session.myVote || {}), guessRound: null, guessedId: null, right: null }
  }
  if (snap.phase === 'best_patient' && prevPhase !== 'best_patient') {
    session.myVote = { ...(session.myVote || {}), bestRound: null, targetId: null }
  }
  session.snap = snap
  session.snapRecvAt = performance.now()
  session.lastSnapTime = Date.now()
  if (session.joined && !snap.players.some(p => p.id === session.selfId)) {
    session.joined = false
    session.snap = null
    session.lastSnapTime = 0
    if (!session.retry) session.retry = setInterval(() => {
      if (session && !session.joined && !session.hostGone && !session.full) playerSayHello()
    }, 2500)
    render(); return
  }
  if (!session.joined) {
    session.joined = snap.players.some(p => p.id === session.selfId)
    if (session.joined && session.retry) { clearInterval(session.retry); session.retry = null }
  }
  if (snap.hostId) session.hostId = snap.hostId
  if (snap.feedbackAt && snap.feedbackAt > (session.lastFeedbackAt || 0)) {
    session.lastFeedbackAt = snap.feedbackAt
    if (snap.phase !== 'lobby') toast(snap.feedback)
  }
  render()
}

/* ---------- read helpers on host state ---------- */

function connectedPlayers() {
  return Object.entries(session.state.players).filter(([, p]) => p.connected).map(([id, p]) => ({ id, ...p }))
}
function patientList(st) {
  return connectedPlayers().filter(p => p.id !== st.psychiatristId)
}
function currentPhase() { return session.role === 'host' ? session.state.phase : session.snap?.phase }
function phaseIsActive(phase) { return phase === 'reveal' || phase === 'questioning' || phase === 'diagnosis_vote' || phase === 'best_patient' }

function setFeedback(text) {
  const st = session.state
  st.feedback = text
  st.feedbackAt = Date.now()
}

function snapshot() {
  const st = session.state
  const now = Date.now()
  const players = Object.entries(st.players).map(([id, p]) => ({
    id, name: p.name, ready: !!p.ready, connected: !!p.connected, isHost: !!p.isHost
  })).sort((a, b) => (b.isHost ? 1 : 0) - (a.isHost ? 1 : 0) || (b.connected ? 1 : 0) - (a.connected ? 1 : 0) || a.name.localeCompare(b.name))
  const patients = players.filter(p => p.connected && p.id !== st.psychiatristId)
  const voters = players.filter(p => p.connected)
  const scores = Object.entries(st.scores).map(([id, s]) => ({
    id, name: st.players[id]?.name || s.name, psychiatry: s.psychiatry, bestPatient: s.bestPatient, total: s.psychiatry + s.bestPatient,
    connected: !!st.players[id]?.connected
  })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
  return {
    kind: 'snap', code: st.code, phase: st.phase, round: st.round,
    players, hostId: session.selfId,
    psychiatristId: st.psychiatristId,
    diagnosisId: phaseIsActive(st.phase) || st.phase === 'scoreboard' ? st.diagnosisId : null,
    questionCount: st.questionCount, wrongGuesses: st.wrongGuesses,
    askedPatientId: st.askedPatientId,
    elapsedMs: st.startedAt ? Math.max(0, (st.stoppedAt || now) - st.startedAt) : 0,
    elapsedRunning: !!(st.startedAt && !st.stoppedAt && (st.phase === 'questioning' || st.phase === 'diagnosis_vote' || st.phase === 'reveal')),
    guessedId: st.guessedId,
    guessRemaining: st.phase === 'diagnosis_vote' ? Math.max(0, st.voteDeadline - now) : 0,
    guessVotesIn: st.phase === 'diagnosis_vote' ? patients.filter(p => (p.id in st.votes)).length : 0,
    guessVotesTotal: patients.length,
    guessYes: st.phase === 'diagnosis_vote' ? Object.values(st.votes).filter(v => v === true).length : 0,
    guessNo: st.phase === 'diagnosis_vote' ? Object.values(st.votes).filter(v => v === false).length : 0,
    voteResult: st.voteResult,
    bestRemaining: st.phase === 'best_patient' ? Math.max(0, st.bestDeadline - now) : 0,
    bestVotesIn: st.phase === 'best_patient' ? voters.filter(p => (p.id in st.bestVotes)).length : 0,
    bestVotesTotal: voters.length,
    bestTargets: st.phase === 'best_patient' ? patients.map(p => p.id) : [],
    roundResult: st.roundResult,
    scores,
    history: st.history.slice(0, 20),
    feedback: st.feedback, feedbackAt: st.feedbackAt
  }
}

function broadcast(force = false) {
  if (!session || session.role !== 'host') return
  const now = Date.now()
  if (!force && now - session.lastBroadcast < SNAP_MS) return
  session.lastBroadcast = now
  session.net.sendSnap(snapshot())
  session.snapRecvAt = performance.now()
}

/* ---------- admin / host round control ---------- */

function startRound(choice) {
  const st = session.state
  const conn = connectedPlayers()
  if (conn.length < 2) { toast('You need at least 2 players to start.'); return }
  let psychId = choice && choice !== 'auto' ? choice : null
  if (!psychId || !conn.some(p => p.id === psychId)) {
    const candidates = conn.filter(p => p.id !== st.lastPsychiatristId)
    const pool = candidates.length ? candidates : conn
    psychId = pool[Math.floor(Math.random() * pool.length)].id
  }
  const diag = pickFreshDiagnosis(st.usedDiagnoses)
  if (!diag) { toast('The deck is empty. Refresh the host page for a new deck.'); return }
  st.usedDiagnoses.push(diag.id)
  st.diagnosisId = diag.id
  st.psychiatristId = psychId
  st.lastPsychiatristId = psychId
  st.round += 1
  st.questionCount = 0; st.wrongGuesses = 0
  st.askedPatientId = null; st.lastAskedId = null
  st.startedAt = 0; st.stoppedAt = 0
  st.guessedId = null; st.votes = {}; st.voteDeadline = 0; st.voteResult = null
  st.bestVotes = {}; st.bestDeadline = 0
  st.roundResult = null
  Object.values(st.players).forEach(p => { p.ready = false })
  st.phase = 'reveal'
  closeGuessPicker(); closeQrModal()
  setFeedback('')
  broadcast(true); lastRenderKey = ''; render()
}

function beginQuestioning(force = false) {
  const st = session.state
  if (st.phase !== 'reveal') return
  const conn = connectedPlayers()
  if (!force && !conn.every(p => p.ready)) return
  if (conn.length < 2) { toast('Not enough players.'); return }
  st.phase = 'questioning'
  st.startedAt = Date.now()
  st.askedPatientId = null
  setFeedback('')
  broadcast(true); lastRenderKey = ''; render()
}

function findPatientForQuestion() {
  const st = session.state
  const pool = patientList(st)
  if (!pool.length) return null
  const notLast = pool.filter(p => p.id !== st.lastAskedId)
  const from = notLast.length ? notLast : pool
  return from[Math.floor(Math.random() * from.length)]
}

function askNext(peerId, pass) {
  const st = session.state
  if (peerId !== st.psychiatristId || st.phase !== 'questioning') return
  const target = findPatientForQuestion()
  if (!target) return
  if (!(pass && st.askedPatientId)) st.questionCount += 1
  st.askedPatientId = target.id
  st.lastAskedId = target.id
  broadcast(true); render()
}

function computeRoundScore(st, gaveUp) {
  if (gaveUp) return 0
  const secs = Math.floor(Math.max(0, st.stoppedAt - st.startedAt) / 1000)
  const over = Math.max(0, secs - 60)
  return Math.max(100, 1000 - 50 * st.questionCount - 150 * st.wrongGuesses - 3 * over)
}

function completeRound(gaveUp) {
  const st = session.state
  if (st.phase !== 'questioning' && st.phase !== 'diagnosis_vote') return
  st.stoppedAt = Date.now()
  const score = computeRoundScore(st, gaveUp)
  st.roundResult = {
    correct: !gaveUp, gaveUp: !!gaveUp, score,
    timeMs: Math.max(0, st.stoppedAt - (st.startedAt || st.stoppedAt)),
    questionCount: st.questionCount, wrongGuesses: st.wrongGuesses,
    psychiatristId: st.psychiatristId, diagnosisId: st.diagnosisId,
    guessedId: st.guessedId, bestWinners: [], bestBonus: 300
  }
  if (!gaveUp) ensureScore(st, st.psychiatristId).psychiatry += score
  st.phase = 'best_patient'
  st.bestVotes = {}
  st.askedPatientId = null
  st.voteDeadline = 0
  const targets = patientList(st)
  if (targets.length <= 1) {
    finalizeBest(targets.map(p => p.id), targets.length === 0)
  } else {
    st.bestDeadline = Date.now() + BEST_VOTE_MS
    setFeedback(gaveUp ? 'The diagnosis is revealed. Now vote for the best patient!' : 'Correct! Now vote for the best patient.')
  }
  broadcast(true); lastRenderKey = ''; render()
}

function resolveGuess() {
  const st = session.state
  if (st.phase !== 'diagnosis_vote') return
  const patients = patientList(st)
  const ids = new Set(patients.map(p => p.id))
  const cast = Object.entries(st.votes).filter(([pid]) => ids.has(pid))
  const yes = cast.filter(([, v]) => v === true).length
  const no = cast.filter(([, v]) => v === false).length
  const quorum = Math.floor(patients.length / 2) + 1
  const valid = patients.length > 0 && cast.length >= quorum
  const correct = valid && yes > no
  st.voteResult = { yes, no, correct, valid, guessedId: st.guessedId }
  if (correct) {
    completeRound(false)
    return
  }
  st.wrongGuesses += 1
  st.phase = 'questioning'
  st.votes = {}
  st.voteDeadline = 0
  st.guessedId = null
  st.voteResult = null
  setFeedback(valid ? 'The patients say no. Keep asking!' : 'Not enough patients voted. Keep asking!')
  lastRenderKey = ''
  broadcast(true); render()
}

function resolveBest() {
  const st = session.state
  if (st.phase !== 'best_patient') return
  const targets = new Set(patientList(st).map(p => p.id))
  const tally = {}
  Object.entries(st.bestVotes).forEach(([voter, target]) => {
    if (!targets.has(target)) return
    if (!st.players[voter]?.connected) return
    tally[target] = (tally[target] || 0) + 1
  })
  const max = Math.max(0, ...Object.values(tally))
  const winners = max > 0 ? Object.keys(tally).filter(id => tally[id] === max) : []
  finalizeBest(winners, false)
}

function finalizeBest(winners, noPatients) {
  const st = session.state
  const bonus = 300
  winners.forEach(id => { ensureScore(st, id).bestPatient += bonus })
  if (st.roundResult) {
    st.roundResult.bestWinners = winners
    st.roundResult.bestBonus = bonus
    const diag = deckById(st.diagnosisId)
    st.history.unshift({
      round: st.round, at: Date.now(),
      psychiatristId: st.psychiatristId, psychiatristName: st.players[st.psychiatristId]?.name || 'Psychiatrist',
      diagnosisId: st.diagnosisId, diagnosisTitle: diag?.title || '',
      correct: st.roundResult.correct, gaveUp: st.roundResult.gaveUp,
      questionCount: st.roundResult.questionCount, wrongGuesses: st.roundResult.wrongGuesses,
      timeMs: st.roundResult.timeMs, score: st.roundResult.score,
      bestWinners: winners.slice(), bestWinnerNames: winners.map(id => st.players[id]?.name || 'Player'),
      bestBonus: winners.length ? bonus : 0
    })
  }
  st.phase = 'scoreboard'
  st.bestDeadline = 0
  closeGuessPicker()
  if (!winners.length) setFeedback(noPatients ? 'No patients left to award.' : 'No best-patient votes came in, so no bonus this round.')
  lastRenderKey = ''
  broadcast(true); render()
}

function abortRound(reason) {
  const st = session.state
  if (!phaseIsActive(st.phase)) return
  st.phase = 'lobby'
  st.psychiatristId = null; st.diagnosisId = null
  st.askedPatientId = null; st.lastAskedId = null
  st.startedAt = 0; st.stoppedAt = 0
  st.guessedId = null; st.votes = {}; st.voteDeadline = 0; st.voteResult = null
  st.bestVotes = {}; st.bestDeadline = 0; st.roundResult = null
  st.questionCount = 0; st.wrongGuesses = 0
  Object.values(st.players).forEach(p => { p.ready = false })
  closeGuessPicker(); closeQrModal()
  setFeedback(reason || 'Round cancelled.')
  lastRenderKey = ''
  broadcast(true); render()
}

function nextRound() {
  const st = session.state
  if (st.phase !== 'scoreboard') return
  st.phase = 'lobby'
  st.psychiatristId = null; st.diagnosisId = null
  st.askedPatientId = null; st.lastAskedId = null
  st.startedAt = 0; st.stoppedAt = 0
  st.guessedId = null; st.votes = {}; st.voteDeadline = 0; st.voteResult = null
  st.bestVotes = {}; st.bestDeadline = 0; st.roundResult = null
  st.questionCount = 0; st.wrongGuesses = 0
  Object.values(st.players).forEach(p => { p.ready = false })
  setFeedback('')
  lastRenderKey = ''
  broadcast(true); render()
}

function endRoom() {
  if (!session || session.role !== 'host') return
  try { session.net.sendEvent({ kind: 'session_ended' }) } catch (e) {}
  session.net.close()
  clearInterval(hostTimer); hostTimer = null
  try { session.wakeLock?.release?.() } catch (e) {}
  session = null
  closeQrModal(); closeGuessPicker()
  history.replaceState(null, '', location.pathname)
  renderHome()
}

/* ---------- intents arriving at the host ---------- */

function hostIntent(rawPeerId, msg) {
  if (!session || session.role !== 'host' || !msg || typeof msg !== 'object') return
  const peerId = typeof rawPeerId === 'string' ? rawPeerId : (rawPeerId?.peerId || rawPeerId?.id || String(rawPeerId))
  const st = session.state
  let p = st.players[peerId]

  if (msg.type === 'join') {
    const name = String(msg.name || 'Guest').slice(0, 24).trim() || 'Guest'
    if (!p && Object.keys(st.players).length >= MAX_PLAYERS) {
      session.net.sendEvent({ kind: 'room_full', max: MAX_PLAYERS }, peerId); return
    }
    if (!p) {
      p = st.players[peerId] = { name, connected: true, isHost: false, ready: false, lastSeen: Date.now() }
      ensureScore(st, peerId)
    } else {
      p.name = name; p.connected = true
      if (st.scores[peerId]) st.scores[peerId].name = name
    }
    p.lastSeen = Date.now()
    session.net.sendSnap(snapshot(), peerId)
    broadcast(true); render()
    return
  }
  if (!p) return
  if (msg.type === 'ping') { p.lastSeen = Date.now(); if (!p.connected) p.connected = true; return }
  p.lastSeen = Date.now()

  if (msg.type === 'leave') {
    hostPeerLeft(peerId)
  } else if (msg.type === 'ready') {
    if (st.phase === 'reveal') { p.ready = !!msg.ready; broadcast(true); render() }
  } else if (msg.type === 'ask') {
    askNext(peerId, !!msg.pass)
  } else if (msg.type === 'guess') {
    if (peerId !== st.psychiatristId || st.phase !== 'questioning') return
    const diag = deckById(msg.diagnosisId)
    if (!diag) return
    closeGuessPicker()
    st.guessedId = diag.id
    st.votes = {}
    st.voteDeadline = Date.now() + GUESS_VOTE_MS
    st.askedPatientId = null
    st.phase = 'diagnosis_vote'
    st.voteResult = null
    setFeedback('')
    lastRenderKey = ''
    broadcast(true); render()
  } else if (msg.type === 'guess_vote') {
    if (st.phase !== 'diagnosis_vote') return
    if (peerId === st.psychiatristId) return
    st.votes[peerId] = !!msg.right
    broadcast(true); render()
  } else if (msg.type === 'give_up') {
    if (peerId !== st.psychiatristId || st.phase !== 'questioning') return
    completeRound(true)
  } else if (msg.type === 'best_vote') {
    if (st.phase !== 'best_patient') return
    const target = String(msg.targetId || '')
    if (target === peerId) return
    if (target === st.psychiatristId) return
    if (!patientList(st).some(x => x.id === target)) return
    st.bestVotes[peerId] = target
    broadcast(true); render()
  }
}

function hostPeerLeft(peerId) {
  const st = session.state
  const p = st.players[peerId]
  if (!p) return
  p.connected = false
  p.ready = false
  delete st.votes[peerId]
  delete st.bestVotes[peerId]
  if (phaseIsActive(st.phase)) {
    if (peerId === st.psychiatristId) abortRound('The psychiatrist left, so the round was cancelled.')
    else if (!patientList(st).length) abortRound('All the patients left, so the round was cancelled.')
  }
  broadcast(true); render()
}

function hostTick() {
  if (!session || session.role !== 'host') return
  const st = session.state
  const now = Date.now()
  // The host is also a player, so keep its own presence fresh.
  if (st.players[session.selfId]) {
    st.players[session.selfId].lastSeen = now
    st.players[session.selfId].connected = true
  }

  if (st.phase === 'reveal') {
    const conn = connectedPlayers()
    if (conn.length >= 2 && conn.every(p => p.ready)) beginQuestioning()
    else broadcast()
  } else if (st.phase === 'questioning') {
    broadcast()
  } else if (st.phase === 'diagnosis_vote') {
    const patients = patientList(st)
    const allVoted = patients.length > 0 && patients.every(p => p.id in st.votes)
    if (now >= st.voteDeadline || allVoted) resolveGuess()
    else broadcast()
  } else if (st.phase === 'best_patient') {
    const voters = connectedPlayers()
    const allVoted = voters.length > 0 && voters.every(p => p.id in st.bestVotes)
    if (now >= st.bestDeadline || allVoted) resolveBest()
    else broadcast()
  } else if (st.phase === 'lobby' || st.phase === 'scoreboard') {
    broadcast()
  }

  if (now - (session.lastHeartbeat || 0) > HEARTBEAT_MS) {
    session.lastHeartbeat = now
    broadcast(true)
  }

  for (const [id, p] of Object.entries(st.players)) {
    if (now - (p.lastSeen || 0) > STALE_MS) {
      if (p.isHost) continue
      delete st.players[id]
      delete st.votes[id]
      delete st.bestVotes[id]
      if (phaseIsActive(st.phase)) {
        if (id === st.psychiatristId) abortRound('The psychiatrist was gone too long, so the round was cancelled.')
        else if (!patientList(st).length) abortRound('All the patients left, so the round was cancelled.')
      }
      broadcast(true)
      continue
    }
    if (p.connected && now - (p.lastSeen || 0) > DISCONNECT_MS) {
      p.connected = false
      p.ready = false
      delete st.votes[id]
      delete st.bestVotes[id]
      if (phaseIsActive(st.phase)) {
        if (id === st.psychiatristId) abortRound('The psychiatrist disconnected, so the round was cancelled.')
        else if (!patientList(st).length) abortRound('All the patients disconnected, so the round was cancelled.')
      }
      broadcast(true)
    }
  }
  render()
}

/* ------------------------------------------------------------------ */
/* rendering                                                           */
/* ------------------------------------------------------------------ */

function viewSnap() {
  if (!session) return null
  return session.role === 'host' ? snapshot() : session.snap
}
function someConnected(snap, id) {
  return !!snap?.players?.some(p => p.id === id && p.connected)
}

function render() {
  if (!session) { renderHome(); return }
  if (session.role === 'player') {
    if (session.full) { renderFull(); return }
    if (session.hostGone) { renderGone(); return }
    if (!session.snap || !session.joined) { renderConnecting(); return }
  }
  const snap = viewSnap()
  if (!snap) { renderConnecting(); return }
  if (session.role === 'host' && snap.feedbackAt && snap.feedbackAt > (session.lastFeedbackAt || 0)) {
    session.lastFeedbackAt = snap.feedbackAt
    if (snap.feedback && snap.phase !== 'lobby' && snap.phase !== 'scoreboard') toast(snap.feedback)
  }
  const key = JSON.stringify({
    role: session.role, self: session.selfId, admin: session.adminOpen,
    phase: snap.phase, round: snap.round, players: snap.players,
    psych: snap.psychiatristId, diag: snap.diagnosisId, asked: snap.askedPatientId,
    q: snap.questionCount, w: snap.wrongGuesses, guessed: snap.guessedId,
    votes: [snap.guessVotesIn, snap.guessVotesTotal, snap.guessYes, snap.guessNo],
    best: [snap.bestVotesIn, snap.bestVotesTotal, snap.bestTargets],
    result: snap.roundResult, scores: snap.scores, history: snap.history, fb: snap.feedbackAt
  })
  if (key !== lastRenderKey) {
    lastRenderKey = key
    app.innerHTML = roomHtml(snap)
    if (snap.phase !== 'questioning') closeGuessPicker()
    if (session.role === 'host' && snap.phase !== 'lobby') closeQrModal()
  } else {
    // still refresh the small live counters that are not part of the key
    const tiny = $('my-vote-state')
    if (tiny) tiny.textContent = ''
  }
  updateClocks(snap)
  syncGuessPicker(snap)
  if (document.body.dataset.inroom !== '1') document.body.dataset.inroom = '1'
}

function renderConnecting() {
  lastRenderKey = 'connecting'
  app.innerHTML = `
    <div class="screen center">
      <div class="mark big">🛋️</div>
      <h2>Joining room ${esc(session.code)}</h2>
      <p class="hint">Keep this page open. Waiting for the host…</p>
      <div class="spinner" aria-hidden="true"></div>
      <button class="btn ghost" data-action="go-home">Cancel</button>
    </div>`
}
function renderFull() {
  lastRenderKey = 'full'
  app.innerHTML = `
    <div class="screen center">
      <div class="mark big">🚪</div>
      <h2>This room is full</h2>
      <p class="hint">A room fits up to ${MAX_PLAYERS} players. Try again once a slot frees up.</p>
      <button class="btn primary" data-action="go-home">Back</button>
    </div>`
}
function renderGone() {
  lastRenderKey = 'gone'
  app.innerHTML = `
    <div class="screen center">
      <div class="mark big">📴</div>
      <h2>The room has ended</h2>
      <p class="hint">The host closed the session, or the connection was quiet for too long.</p>
      <button class="btn primary" data-action="go-home">Back to home</button>
    </div>`
}

const PHASE_LABEL = {
  lobby: 'Lobby', reveal: 'Reading the diagnosis', questioning: 'Question time',
  diagnosis_vote: 'Patients voting', best_patient: 'Best patient vote', scoreboard: 'Round results'
}

function roleLabel(snap, selfId) {
  if (snap.psychiatristId === selfId) return 'You are the psychiatrist'
  return 'You are a patient'
}

function playerChips(snap, selfId, opts = {}) {
  return snap.players.map(p => {
    const tags = []
    if (p.id === snap.psychiatristId) tags.push('🛋️ psychiatrist')
    if (p.id === selfId) tags.push('you')
    if (p.isHost) tags.push('host')
    if (!p.connected) tags.push('offline')
    return `<div class="pchip ${p.connected ? '' : 'off'} ${p.id === selfId ? 'me' : ''} ${p.id === snap.psychiatristId ? 'psych' : ''}">
      <span class="pname">${esc(p.name)}</span>
      ${tags.length ? `<span class="ptags">${tags.join(' · ')}</span>` : ''}
      ${opts.ready && snap.phase === 'reveal' && p.connected ? `<span class="ready-dot ${p.ready ? 'on' : ''}">${p.ready ? '✓ ready' : 'reading'}</span>` : ''}
    </div>`
  }).join('')
}

function scoreTable(snap) {
  return `<table class="scores">
    <thead><tr><th>Player</th><th>Psychiatry</th><th>Best patient</th><th>Total</th></tr></thead>
    <tbody>${snap.scores.map(s => `<tr class="${s.connected ? '' : 'off'}">
      <td>${esc(s.name)}</td><td>${s.psychiatry}</td><td>${s.bestPatient}</td><td><strong>${s.total}</strong></td>
    </tr>`).join('')}</tbody>
  </table>`
}

function roundSummary(snap, opts = {}) {
  const r = snap.roundResult
  if (!r) return ''
  const diag = deckById(r.diagnosisId)
  const psych = snap.players.find(p => p.id === r.psychiatristId)
  const winners = (r.bestWinners || []).map(id => snap.players.find(p => p.id === id)?.name).filter(Boolean)
  return `
    <div class="card result ${r.correct ? 'good' : 'bad'}">
      <div class="result-top">${r.correct ? '✅ Diagnosis confirmed' : (r.gaveUp ? '🏳️ Psychiatrist gave up' : '🙈 Not quite')}</div>
      <h2 class="diag-title">${esc(diag?.title || '')}</h2>
      <p class="diag-hint">${esc(diag?.hint || '')}</p>
      <div class="statgrid">
        <div><span>Psychiatrist</span><strong>${esc(psych?.name || '—')}</strong></div>
        <div><span>Questions</span><strong>${r.questionCount}</strong></div>
        <div><span>Wrong guesses</span><strong>${r.wrongGuesses}</strong></div>
        <div><span>Time</span><strong>${fmtTime(r.timeMs)}</strong></div>
        <div><span>Round score</span><strong>${r.score}</strong></div>
        <div><span>Best patient</span><strong>${winners.length ? esc(winners.join(', ')) : '—'}</strong></div>
      </div>
    </div>`
}

function lobbyHtml(snap) {
  const selfId = session.selfId
  const isHost = session.role === 'host'
  const conn = snap.players.filter(p => p.connected)
  const autoLabel = snap.players.some(p => p.id !== snap.players.find(x => x.id === snap.hostId)?.id)
  const options = snap.players.filter(p => p.connected).map(p => `<option value="${esc(p.id)}">${esc(p.name)}${p.id === selfId ? ' (you)' : ''}</option>`).join('')
  return `
    <div class="card hero">
      <div class="kicker">Room ${esc(snap.code)}</div>
      <h2>${snap.round > 0 ? 'Next round' : 'Everyone in?'}</h2>
      <p>One player is the psychiatrist. Everyone else gets the same secret diagnosis and acts it out while the psychiatrist asks questions.</p>
    </div>
    <div class="card">
      <h3>Players <span class="muted">${conn.length} connected</span></h3>
      <div class="pchips">${playerChips(snap, selfId)}</div>
      ${conn.length < 2 ? `<p class="hint">At least 2 players are needed. Share the room code or QR code.</p>` : ''}
      ${isHost ? `
        <div class="joinline">
          <button class="btn" data-action="show-qr">Show QR code</button>
          <button class="btn ghost" data-action="copy-link">Copy link</button>
        </div>` : ''}
    </div>
    ${isHost ? `
      <div class="card">
        <h3>Host controls</h3>
        <div class="field">
          <label for="psych-select">Who is the psychiatrist?</label>
          <select id="psych-select">
            <option value="auto">🎲 Pick at random (rotates each round)</option>
            ${options}
          </select>
        </div>
        <button class="btn accent big" data-action="start-round" ${conn.length < 2 ? 'disabled' : ''}>Start round</button>
        <p class="hint">You can play too. Your admin controls stay here on this device.</p>
      </div>` : `
      <div class="card center">
        <p class="hint">Waiting for the host to start the round…</p>
      </div>`}
    ${snap.history.length ? `<div class="card"><h3>Earlier rounds</h3>${historyHtml(snap)}</div>` : ''}`
}

function historyHtml(snap) {
  return `<ul class="history">${snap.history.slice(0, 6).map(h => `<li>
    <span class="h-round">R${h.round}</span>
    <span class="h-main"><strong>${esc(h.diagnosisTitle)}</strong><br>
    <span class="muted">${esc(h.psychiatristName)} · ${h.questionCount} questions · ${h.wrongGuesses} wrong · ${fmtTime(h.timeMs)} · ${h.score} pts${h.bestWinnerNames?.length ? ' · best: ' + esc(h.bestWinnerNames.join(', ')) : ''}</span></span>
  </li>`).join('')}</ul>`
}

function revealHtml(snap) {
  const selfId = session.selfId
  const diag = deckById(snap.diagnosisId)
  const isPsych = snap.psychiatristId === selfId
  const me = snap.players.find(p => p.id === selfId)
  const ready = !!me?.ready
  const psych = snap.players.find(p => p.id === snap.psychiatristId)
  const patients = snap.players.filter(p => p.connected && p.id !== snap.psychiatristId)
  const readyCount = snap.players.filter(p => p.connected && p.ready).length
  const total = snap.players.filter(p => p.connected).length

  if (isPsych) {
    return `
      <div class="card hero psych">
        <div class="kicker">Round ${snap.round}</div>
        <h2>You are the psychiatrist 🛋️</h2>
        <p>You do not know the diagnosis. Ask questions and try to work out what all your patients believe.</p>
        <p class="hint">Your patients: <strong>${patients.map(p => esc(p.name)).join(', ')}</strong></p>
        ${ready ? `<p class="waiting">✓ You’re ready. Waiting for everyone else…</p>` : `<button class="btn primary big" data-action="toggle-ready">I’m ready</button>`}
        <p class="hint">${readyCount} of ${total} ready</p>
      </div>`
  }
  return `
    <div class="card hero diagnosis">
      <div class="kicker">Secret diagnosis · only patients see this</div>
      <h2 class="diag-title">${esc(diag?.title || '')}</h2>
      <p class="diag-hint">${esc(diag?.hint || '')}</p>
      <p class="hint">Answer the psychiatrist’s questions as this character. Never say the diagnosis out loud.</p>
      ${ready ? `<p class="waiting">✓ You’re ready. Waiting for everyone else…</p>` : `<button class="btn primary big" data-action="toggle-ready">Got it, I’m ready</button>`}
      <p class="hint">${readyCount} of ${total} ready</p>
    </div>`
}

function questioningHtml(snap) {
  const selfId = session.selfId
  const isPsych = snap.psychiatristId === selfId
  const diag = deckById(snap.diagnosisId)
  const asked = snap.players.find(p => p.id === snap.askedPatientId)
  const psych = snap.players.find(p => p.id === snap.psychiatristId)
  const stats = `
    <div class="stats">
      <div><span>Questions</span><strong>${snap.questionCount}</strong></div>
      <div><span>Wrong guesses</span><strong>${snap.wrongGuesses}</strong></div>
      <div><span>Time</span><strong data-clock="elapsed">0:00</strong></div>
    </div>`
  if (isPsych) {
    return `
      <div class="card hero psych">
        <div class="kicker">You are the psychiatrist · ${esc(psych?.name || '')}</div>
        ${asked ? `
          <div class="asked-banner">
            <span>Your patient</span>
            <strong>${esc(asked.name)}</strong>
            <p class="hint">${snap.askedPatientId === selfId ? '' : 'Ask them a question out loud and listen carefully.'}</p>
          </div>` : `
          <h2>Ready when you are.</h2>
          <p>Press the button and the game picks who you get to question.</p>`}
        ${stats}
        <div class="btnrow">
          <button class="btn accent big" data-action="ask">${asked ? '🔁 Ask someone else' : '🗣️ Ask a patient'}</button>
          ${asked ? `<button class="btn ghost" data-action="ask-other">Skip to another patient (no cost)</button>` : ''}
        </div>
        <button class="btn primary big" data-action="open-guess">💡 Make a diagnosis</button>
        <button class="btn ghost small" data-action="give-up">Give up and reveal</button>
      </div>`
  }
  const imAsked = snap.askedPatientId === selfId
  return `
    ${imAsked ? `
      <div class="card hero asked-card">
        <div class="kicker">You’re on the couch</div>
        <h2>${esc(asked?.name || 'You')}, answer out loud!</h2>
        <p>${esc(psych?.name || 'The psychiatrist')} is asking you a question. Answer as your character.</p>
      </div>` : `
      <div class="card hero">
        <div class="kicker">${esc(psych?.name || 'The psychiatrist')} is asking</div>
        <h2>${asked ? esc(asked.name) : 'Picking a patient…'}</h2>
        <p class="hint">${asked ? 'Listen closely. You might be next.' : ''}</p>
      </div>`}
    ${stats}
    <div class="card secret-card">
      <div class="kicker">Your secret diagnosis</div>
      <strong>${esc(diag?.title || '')}</strong>
      <p class="hint">${esc(diag?.hint || '')}</p>
    </div>`
}

function diagnosisVoteHtml(snap) {
  const selfId = session.selfId
  const isPsych = snap.psychiatristId === selfId
  const guessed = deckById(snap.guessedId)
  const yes = snap.guessYes, no = snap.guessNo
  const tally = `<div class="tally"><span class="yes">👍 Right ${yes}</span><span class="no">👎 Wrong ${no}</span><span class="count">${snap.guessVotesIn}/${snap.guessVotesTotal} voted</span></div>`
  if (isPsych) {
    return `
      <div class="card hero psych">
        <div class="kicker">Your diagnosis</div>
        <h2 class="diag-title">${esc(guessed?.title || '')}</h2>
        <p>The patients are voting on whether you got it right.</p>
        ${tally}
        <div class="clockline">⏱ <strong data-clock="guess">0:30</strong></div>
      </div>`
  }
  // Player: has this player voted? We cannot know own vote from snapshot, so local state remembers it.
  const myVote = session.myVote
  if (myVote && myVote.guessRound === snap.round && myVote.guessedId === snap.guessedId) {
    return `
      <div class="card hero">
        <div class="kicker">You voted</div>
        <h2>${myVote.right ? '👍 That’s right' : '👎 Not quite'}</h2>
        <p class="hint">Waiting for the other patients… <strong data-clock="guess">0:30</strong></p>
        ${tally}
      </div>`
  }
  return `
    <div class="card hero">
      <div class="kicker">${esc(snap.players.find(p => p.id === snap.psychiatristId)?.name || 'The psychiatrist')} suggests…</div>
      <h2 class="diag-title">${esc(guessed?.title || '')}</h2>
      <p>Is that the diagnosis everyone was given?</p>
      <div class="btnrow">
        <button class="btn accent big" data-action="guess-vote" data-right="1">👍 That’s right</button>
        <button class="btn big" data-action="guess-vote" data-right="0">👎 Not quite</button>
      </div>
      <div class="clockline">⏱ <strong data-clock="guess">0:30</strong> · ${snap.guessVotesIn}/${snap.guessVotesTotal} voted</div>
    </div>`
}

function bestPatientHtml(snap) {
  const selfId = session.selfId
  const targets = snap.bestTargets.map(id => snap.players.find(p => p.id === id)).filter(Boolean)
  const isPsych = snap.psychiatristId === selfId
  const myVote = session.myVote
  const votedFor = myVote && myVote.bestRound === snap.round ? myVote.targetId : null
  const diag = deckById(snap.diagnosisId)
  const r = snap.roundResult || {}
  const header = isPsych
    ? (r.gaveUp
      ? `<div class="card hero"><div class="kicker">You gave up</div><h2>The diagnosis was: ${esc(diag?.title || '')}</h2></div>`
      : `<div class="card hero good"><div class="kicker">The patients said yes</div><h2>You got it: ${esc(diag?.title || '')}</h2></div>`)
    : ''
  if (votedFor) {
    const name = snap.players.find(p => p.id === votedFor)?.name || '—'
    return `${header}
      <div class="card hero">
        <div class="kicker">Best patient vote</div>
        <h2>You voted for ${esc(name)}</h2>
        <p class="hint">Waiting for the others… <strong data-clock="best">0:30</strong></p>
      </div>`
  }
  const choices = targets.filter(p => p.id !== selfId)
  return `${header}
    <div class="card hero">
      <div class="kicker">Best patient vote</div>
      <h2>Who played their diagnosis best?</h2>
      <p class="hint">Everyone votes, including the psychiatrist. You can’t vote for yourself.</p>
      <div class="vote-grid">
        ${choices.map(p => `<button class="btn vote-btn" data-action="best-vote" data-target="${esc(p.id)}">${esc(p.name)}</button>`).join('')}
      </div>
      <div class="clockline">⏱ <strong data-clock="best">0:30</strong> · ${snap.bestVotesIn}/${snap.bestVotesTotal} voted</div>
    </div>`
}

function scoreboardHtml(snap) {
  const isHost = session.role === 'host'
  return `
    ${roundSummary(snap)}
    <div class="card">
      <h3>Scoreboard</h3>
      ${scoreTable(snap)}
    </div>
    ${isHost ? `
      <div class="card">
        <button class="btn accent big" data-action="next-round">Next round</button>
        <p class="hint">The psychiatrist role rotates automatically unless you pick someone.</p>
      </div>` : `
      <div class="card center"><p class="hint">Waiting for the host to start the next round…</p></div>`}`
}

function adminHtml(snap) {
  if (session.role !== 'host') return ''
  const open = session.adminOpen
  const active = ['reveal', 'questioning', 'diagnosis_vote', 'best_patient'].includes(snap.phase)
  return `
    <button class="admin-fab" data-action="admin-toggle" aria-expanded="${open}">⚙️ Admin</button>
    ${open ? `<div class="admin-panel">
      <div class="kicker">Host admin · you are playing as <strong>${esc(session.name)}</strong></div>
      <p class="hint">Visible only on this device. The secret diagnosis never shows here.</p>
      <div class="admin-actions">
        ${snap.phase === 'reveal' ? `<button class="btn small" data-action="admin-force-questioning">Start questioning now</button>` : ''}
        ${snap.phase === 'diagnosis_vote' || snap.phase === 'best_patient' ? `<button class="btn small" data-action="admin-skip">Close this vote now</button>` : ''}
        ${active ? `<button class="btn small" data-action="admin-abort">Cancel round</button>` : ''}
        <button class="btn small ghost" data-action="admin-end">End room</button>
      </div>
    </div>` : ''}`
}

function roomHtml(snap) {
  const selfId = session.selfId
  const isPsych = snap.psychiatristId === selfId
  let body = ''
  if (snap.phase === 'lobby') body = lobbyHtml(snap)
  else if (snap.phase === 'reveal') body = revealHtml(snap)
  else if (snap.phase === 'questioning') body = questioningHtml(snap)
  else if (snap.phase === 'diagnosis_vote') body = diagnosisVoteHtml(snap)
  else if (snap.phase === 'best_patient') body = bestPatientHtml(snap)
  else if (snap.phase === 'scoreboard') body = scoreboardHtml(snap)
  const conn = snap.players.filter(p => p.connected).length
  return `
    <div class="screen room">
      <header class="topbar">
        <div class="brand-mini"><span class="mark-mini">🛋️</span> Psychiatrist</div>
        <div class="topmeta">
          <span class="phase-chip">${esc(PHASE_LABEL[snap.phase] || '')}</span>
          <span class="room-chip">Room <strong>${esc(snap.code)}</strong></span>
        </div>
      </header>
      <div class="subbar">
        <span>${snap.phase === 'lobby' ? `${conn} player${conn === 1 ? '' : 's'}` : (isPsych ? '🧑‍⚕️ You are the psychiatrist' : '🛌 You are a patient')}</span>
        ${snap.round ? `<span>Round ${snap.round}</span>` : ''}
        ${snap.feedback && snap.phase !== 'scoreboard' ? `<span class="fb">${esc(snap.feedback)}</span>` : ''}
      </div>
      <main class="content">${body}</main>
      ${snap.phase !== 'lobby' && snap.phase !== 'scoreboard' ? `<details class="roster"><summary>Players (${conn})</summary><div class="pchips">${playerChips(snap, selfId)}</div></details>` : ''}
      ${adminHtml(snap)}
    </div>`
}

/* ---------- live clocks ---------- */

function updateClocks(snap) {
  const elapsedEls = document.querySelectorAll('[data-clock="elapsed"]')
  if (elapsedEls.length) {
    const base = snap.elapsedMs || 0
    const add = snap.elapsedRunning ? Math.max(0, performance.now() - session.snapRecvAt) : 0
    const text = fmtTime(base + add)
    elapsedEls.forEach(el => { el.textContent = text })
  }
  const rem = { guess: snap.guessRemaining, best: snap.bestRemaining }
  for (const kind of ['guess', 'best']) {
    const els = document.querySelectorAll(`[data-clock="${kind}"]`)
    if (!els.length) continue
    let ms = rem[kind] || 0
    if (snap.phase === (kind === 'guess' ? 'diagnosis_vote' : 'best_patient')) {
      ms = Math.max(0, ms - Math.max(0, performance.now() - session.snapRecvAt))
    }
    const text = fmtTime(ms)
    els.forEach(el => { el.textContent = text })
  }
}

/* ------------------------------------------------------------------ */
/* overlays: QR, guess picker                                          */
/* ------------------------------------------------------------------ */

function closeQrModal() { $('qr-modal')?.remove() }

function openQrModal() {
  if (!session || session.role !== 'host') return
  closeQrModal()
  const code = session.code
  let svg = ''
  try {
    const qr = qrcode(0, 'M')
    qr.addData(roomUrl(code))
    qr.make()
    svg = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })
  } catch (e) {}
  const el = document.createElement('div')
  el.id = 'qr-modal'
  el.className = 'overlay'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', 'Scan to join')
  el.innerHTML = `
    <div class="modal qr-card">
      <div class="kicker">Scan to join room ${esc(code)}</div>
      <div class="qrbox">${svg}</div>
      <div class="bigcode">${esc(code)}</div>
      <p class="hint break">${esc(roomUrl(code))}</p>
      <button class="btn primary big" data-qr-close>Done</button>
    </div>`
  el.addEventListener('click', e => {
    if (e.target === el || e.target.closest('[data-qr-close]')) closeQrModal()
  })
  document.body.appendChild(el)
}

function closeGuessPicker() { $('guess-modal')?.remove() }

function openGuessPicker() {
  if ($('guess-modal')) return
  if (session.role === 'player' && !(session.snap?.phase === 'questioning' && session.snap?.psychiatristId === session.selfId)) return
  session.guessSelected = null
  const el = document.createElement('div')
  el.id = 'guess-modal'
  el.className = 'overlay'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', 'Suggest a diagnosis')
  el.innerHTML = `
    <div class="modal guess-card">
      <div class="guess-head">
        <strong>Suggest a diagnosis</strong>
        <button class="btn ghost small" data-guess-close>Close</button>
      </div>
      <p class="hint">The patients will vote on whether you are right. A wrong guess costs 150 points, so think first.</p>
      <input id="guess-search" type="search" placeholder="Search diagnoses…" autocomplete="off">
      <div class="guess-list" id="guess-list"></div>
      <div class="guess-foot">
        <div class="guess-picked" id="guess-picked">Nothing picked yet</div>
        <button class="btn primary big" id="guess-confirm" disabled>Suggest this</button>
      </div>
    </div>`
  document.body.appendChild(el)
  el.addEventListener('click', e => {
    if (e.target === el || e.target.closest('[data-guess-close]')) closeGuessPicker()
    const item = e.target.closest('.guess-item')
    if (item) {
      session.guessSelected = item.dataset.id
      el.querySelectorAll('.guess-item').forEach(x => x.classList.toggle('sel', x === item))
      const d = deckById(session.guessSelected)
      $('guess-picked').textContent = d ? 'Selected: ' + d.title : 'Nothing picked yet'
      $('guess-confirm').disabled = !session.guessSelected
    }
  })
  $('guess-confirm').addEventListener('click', () => {
    if (!session.guessSelected) return
    const chosen = session.guessSelected
    closeGuessPicker()
    sendIntent({ type: 'guess', diagnosisId: chosen })
  })
  $('guess-search').addEventListener('input', e => renderGuessList(e.target.value))
  renderGuessList('')
  setTimeout(() => $('guess-search')?.focus(), 50)
}

function renderGuessList(query) {
  const list = $('guess-list')
  if (!list) return
  const q = String(query || '').trim().toLowerCase()
  const items = DECK.filter(d => !q || d.title.toLowerCase().includes(q) || d.hint.toLowerCase().includes(q) || d.family.toLowerCase().includes(q))
  if (!items.length) { list.innerHTML = '<p class="hint">No diagnosis matches that. Try another word.</p>'; return }
  let html = '', lastFamily = ''
  items.forEach(d => {
    if (d.family !== lastFamily) { html += `<div class="guess-family">${esc(d.family)}</div>`; lastFamily = d.family }
    html += `<button class="guess-item ${session.guessSelected === d.id ? 'sel' : ''}" data-id="${esc(d.id)}" type="button">${esc(d.title)}</button>`
  })
  list.innerHTML = html
}

function syncGuessPicker(snap) {
  const el = $('guess-modal')
  if (!el) return
  const playing = session.role === 'host' || session.snap
  if (!playing || snap.phase !== 'questioning' || snap.psychiatristId !== session.selfId) closeGuessPicker()
}

/* ------------------------------------------------------------------ */
/* actions                                                             */
/* ------------------------------------------------------------------ */

function sendIntent(msg) {
  if (!session) return
  if (session.role === 'host') hostIntent(session.selfId, msg)
  else session.net.sendIntent(msg, session.hostId)
}

function handleAction(action, el) {
  if (!session) {
    if (action === 'join-room') {
      const name = ($('name')?.value || '').trim()
      const code = ($('code')?.value || '').trim().toUpperCase()
      joinRoomAsPlayer({ name, code })
    } else if (action === 'create-room') createRoom()
    else if (action === 'scan-qr') openScanner()
    return
  }
  if (action === 'go-home') {
    if (session.role === 'player') {
      try { session.net.sendIntent({ type: 'leave' }, session.hostId) } catch (e) {}
      try { localStorage.removeItem(playerKey(session.code)) } catch (e) {}
    }
    session?.net?.close()
    session = null
    closeQrModal(); closeGuessPicker()
    history.replaceState(null, '', location.pathname)
    renderHome(); return
  }
  if (action === 'show-qr') { openQrModal(); return }
  if (action === 'copy-link') {
    const link = roomUrl(session.code)
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(() => toast('Link copied ✓')).catch(() => toast(link))
    else toast(link)
    return
  }
  if (action === 'admin-toggle') { session.adminOpen = !session.adminOpen; lastRenderKey = ''; render(); return }
  if (session.role === 'host') {
    if (action === 'start-round') { startRound($('psych-select')?.value || 'auto'); return }
    if (action === 'next-round') { nextRound(); return }
    if (action === 'admin-force-questioning') { beginQuestioning(true); return }
    if (action === 'admin-skip') {
      const st = session.state
      if (st.phase === 'diagnosis_vote') resolveGuess()
      else if (st.phase === 'best_patient') resolveBest()
      return
    }
    if (action === 'admin-abort') { abortRound('The host cancelled the round.'); return }
    if (action === 'admin-end') { endRoom(); return }
  }
  if (action === 'toggle-ready') {
    const me = snapMe()
    sendIntent({ type: 'ready', ready: !me?.ready })
  } else if (action === 'ask') {
    sendIntent({ type: 'ask' })
  } else if (action === 'ask-other') {
    sendIntent({ type: 'ask', pass: true })
  } else if (action === 'open-guess') {
    openGuessPicker()
  } else if (action === 'give-up') {
    if (window.confirm('Give up and reveal the diagnosis? The psychiatrist scores 0 this round.')) sendIntent({ type: 'give_up' })
  } else if (action === 'guess-vote') {
    const right = el.dataset.right === '1'
    session.myVote = { guessRound: currentSnap()?.round, guessedId: currentSnap()?.guessedId, right }
    sendIntent({ type: 'guess_vote', right })
    lastRenderKey = ''
    render()
  } else if (action === 'best-vote') {
    const targetId = el.dataset.target
    session.myVote = { ...(session.myVote || {}), bestRound: currentSnap()?.round, targetId }
    sendIntent({ type: 'best_vote', targetId })
    lastRenderKey = ''
    render()
  }
}

function currentSnap() { return viewSnap() }
function snapMe() {
  const snap = viewSnap()
  return snap?.players.find(p => p.id === session.selfId)
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]')
  if (!el || !el.closest('#app')) return
  e.preventDefault()
  handleAction(el.dataset.action, el)
})

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

function boot() {
  const bootCode = (new URLSearchParams(location.search).get('room') || '').toUpperCase()
  renderHome()
  if (bootCode) {
    const rec = loadPlayerRecord(bootCode)
    if (rec) joinRoomAsPlayer({ name: rec.name || loadName() || 'Guest', code: bootCode, id: rec.id })
    else if ($('code')) $('code').value = bootCode
  }
  uiTimer = setInterval(() => {
    if (!session) return
    const snap = viewSnap()
    if (snap && lastRenderKey !== 'home' && lastRenderKey !== 'connecting') updateClocks(snap)
  }, 250)
}

window.addEventListener('beforeunload', () => {
  if (session?.role === 'host') { try { session.net.sendEvent({ kind: 'session_ended' }) } catch (e) {} }
})

boot()
