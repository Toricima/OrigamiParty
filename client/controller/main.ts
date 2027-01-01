import {
  EMPTY_INPUT,
  type ClientToServerMessage,
  type ControllerState,
  type HapticPattern,
  type SeatSummary,
  type ServerToClientMessage,
} from '@shared/protocol';
import { PhoneKeepAwake } from './keepAwake';
import { ControllerButtonSfx } from './buttonSfx';

const buttonSfx = new ControllerButtonSfx();

const screenSelect = document.getElementById('screen-select') as HTMLElement;
const screenGamepad = document.getElementById('screen-gamepad') as HTMLElement;
const connDot = document.getElementById('conn-dot') as HTMLElement;
const connText = document.getElementById('conn-text') as HTMLElement;
const hudConnDot = document.getElementById('hud-conn-dot') as HTMLElement;
const roomCodePill = document.getElementById('room-code-pill') as HTMLElement;
const nicknameInput = document.getElementById('nickname-input') as HTMLInputElement;
const selectMessage = document.getElementById('select-message') as HTMLElement;
const hudEmoji = document.getElementById('hud-emoji') as HTMLElement;
const hudName = document.getElementById('hud-name') as HTMLElement;
const gamepadHud = document.getElementById('gamepad-hud') as HTMLElement;
const btnAwake = document.getElementById('btn-awake') as HTMLButtonElement;
const btnFlip = document.getElementById('btn-flip') as HTMLButtonElement;
const btnLeave = document.getElementById('btn-leave') as HTMLButtonElement;
const dpadEl = document.getElementById('dpad') as HTMLElement;
const dpadNub = document.getElementById('dpad-nub') as HTMLElement;

const seatCards = Array.from(document.querySelectorAll<HTMLButtonElement>('.seat-card'));
const faceButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.face-btn'));
const dpadArms = {
  up: dpadEl.querySelector<HTMLElement>('[data-dir="up"]'),
  right: dpadEl.querySelector<HTMLElement>('[data-dir="right"]'),
  down: dpadEl.querySelector<HTMLElement>('[data-dir="down"]'),
  left: dpadEl.querySelector<HTMLElement>('[data-dir="left"]'),
};

let ws: WebSocket | null = null;
let mySeat: number | null = null;
let desiredSeat: number | null = null;
let lastSeats: SeatSummary[] = [];
let lastRoomCode = '----';
let reconnectTimer: number | null = null;
let flippedLandscape = false;

const inputState: ControllerState = { ...EMPTY_INPUT };
let dpadPointerId: number | null = null;
const activeButtonPointers = new Map<number, 'a' | 'b' | 'x' | 'y'>();

try {
  const saved = localStorage.getItem('plushie_nickname');
  if (saved) nicknameInput.value = saved;
} catch {
  // Ignore storage restrictions
}

nicknameInput.addEventListener('input', () => {
  try {
    localStorage.setItem('plushie_nickname', nicknameInput.value.trim());
  } catch {
    // Ignore
  }
});

function vibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported vibration
  }
}

function handleHaptic(pattern: HapticPattern): void {
  if (pattern === 'turn') vibrate([40, 40, 65]);
  else if (pattern === 'win') vibrate([50, 35, 50, 35, 120]);
  else if (pattern === 'bonk') vibrate([95]);
  else vibrate(15);
}

function sendMsg(msg: ClientToServerMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function setConnStatus(status: 'connecting' | 'connected' | 'disconnected', text: string): void {
  connDot.className = `conn-dot ${status}`;
  hudConnDot.className = `conn-dot ${status}`;
  connText.textContent = text;
}

function showMessage(msg: string | null): void {
  if (!msg) {
    selectMessage.hidden = true;
    selectMessage.textContent = '';
  } else {
    selectMessage.hidden = false;
    selectMessage.textContent = msg;
  }
}

function switchScreen(inGamepad: boolean): void {
  screenSelect.hidden = inGamepad;
  screenGamepad.hidden = !inGamepad;
}

function updateRoomUi(roomCode: string, seats: SeatSummary[]): void {
  lastRoomCode = roomCode;
  lastSeats = seats;
  roomCodePill.textContent = `ROOM ${roomCode}`;

  for (const card of seatCards) {
    const idx = Number(card.dataset.seat);
    const s = seats[idx];
    const badge = card.querySelector<HTMLElement>(`[data-seat-badge="${idx}"]`);
    if (!s || !badge) continue;
    const takenByOther = s.mode === 'phone' && mySeat !== idx;
    card.disabled = takenByOther;
    card.classList.toggle('is-taken', takenByOther);
    if (mySeat === idx) {
      badge.textContent = 'Yours!';
    } else if (takenByOther) {
      badge.textContent = `Taken (${s.connectedName || 'Phone'})`;
    } else if (s.mode === 'gamepad') {
      badge.textContent = 'Gamepad';
    } else {
      badge.textContent = 'Tap to Join';
    }
  }

  if (mySeat !== null && seats[mySeat]) {
    const me = seats[mySeat];
    hudEmoji.textContent = me.emoji;
    hudName.textContent = me.name;
    gamepadHud.classList.toggle('is-my-turn', me.isActiveTurn);
    gamepadHud.style.setProperty('--active-seat-color', me.color);
    screenGamepad.style.setProperty('--active-seat-color', me.color);
  }
}

function sendInputNow(): void {
  if (mySeat === null) return;
  sendMsg({ type: 'phone_input', state: { ...inputState } });
}

function updateDpadVisuals(): void {
  dpadEl.classList.toggle('is-active', inputState.dx !== 0 || inputState.dy !== 0);
  dpadArms.up?.classList.toggle('active', inputState.dy < 0);
  dpadArms.down?.classList.toggle('active', inputState.dy > 0);
  dpadArms.left?.classList.toggle('active', inputState.dx < 0);
  dpadArms.right?.classList.toggle('active', inputState.dx > 0);
  dpadNub.style.transform = `translate(${inputState.dx * 10}px, ${inputState.dy * 10}px)`;
}

function isPortraitRotated(): boolean {
  return window.matchMedia('(orientation: portrait)').matches;
}

function computeDpadFromPointer(clientX: number, clientY: number): void {
  const rect = dpadEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const rawVx = clientX - cx;
  const rawVy = clientY - cy;

  // Map screen coordinates into the gamepad's visual landscape axes!
  let vx = rawVx;
  let vy = rawVy;
  if (isPortraitRotated()) {
    if (flippedLandscape) {
      // Rotated -90deg CCW
      vx = -rawVy;
      vy = rawVx;
    } else {
      // Rotated +90deg CW (natural hold: top speaker on left, charging port on right)
      vx = rawVy;
      vy = -rawVx;
    }
  }

  const dist = Math.hypot(vx, vy);
  const size = Math.min(rect.width, rect.height);
  const deadzone = size * 0.11;

  let dx = 0;
  let dy = 0;
  if (dist > deadzone) {
    const nx = vx / dist;
    const ny = vy / dist;
    if (nx < -0.38) dx = -1;
    else if (nx > 0.38) dx = 1;
    if (ny < -0.38) dy = -1;
    else if (ny > 0.38) dy = 1;
  }

  if (dx !== inputState.dx || dy !== inputState.dy) {
    if (dx !== 0 || dy !== 0) {
      vibrate(8);
      buttonSfx.playClick('dpad');
    }
    inputState.dx = dx;
    inputState.dy = dy;
    updateDpadVisuals();
    sendInputNow();
  }
}

function resetAllInputs(): void {
  dpadPointerId = null;
  activeButtonPointers.clear();
  inputState.dx = 0;
  inputState.dy = 0;
  inputState.a = false;
  inputState.b = false;
  inputState.x = false;
  inputState.y = false;
  updateDpadVisuals();
  for (const btn of faceButtons) btn.classList.remove('pressed');
  sendInputNow();
}

dpadEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (dpadPointerId !== null) return;
  dpadPointerId = e.pointerId;
  try {
    dpadEl.setPointerCapture(e.pointerId);
  } catch {
    // Ignore
  }
  computeDpadFromPointer(e.clientX, e.clientY);
});

dpadEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dpadPointerId) return;
  e.preventDefault();
  computeDpadFromPointer(e.clientX, e.clientY);
});

function releaseDpad(e: PointerEvent): void {
  if (e.pointerId !== dpadPointerId) return;
  dpadPointerId = null;
  inputState.dx = 0;
  inputState.dy = 0;
  updateDpadVisuals();
  sendInputNow();
}

dpadEl.addEventListener('pointerup', releaseDpad);
dpadEl.addEventListener('pointercancel', releaseDpad);

function syncButtonsFromPointers(): void {
  const held = new Set(activeButtonPointers.values());
  const nextA = held.has('a');
  const nextB = held.has('b');
  const nextX = held.has('x');
  const nextY = held.has('y');

  if (
    nextA !== inputState.a ||
    nextB !== inputState.b ||
    nextX !== inputState.x ||
    nextY !== inputState.y
  ) {
    inputState.a = nextA;
    inputState.b = nextB;
    inputState.x = nextX;
    inputState.y = nextY;
    sendInputNow();
  }

  for (const btn of faceButtons) {
    const key = btn.dataset.btn as 'a' | 'b' | 'x' | 'y';
    btn.classList.toggle('pressed', held.has(key));
  }
}

for (const btn of faceButtons) {
  const key = btn.dataset.btn as 'a' | 'b' | 'x' | 'y';
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    activeButtonPointers.set(e.pointerId, key);
    vibrate(12);
    buttonSfx.playClick(key);
    syncButtonsFromPointers();
  });

  const releaseBtn = (e: PointerEvent) => {
    if (!activeButtonPointers.has(e.pointerId)) return;
    activeButtonPointers.delete(e.pointerId);
    buttonSfx.playClick('release');
    syncButtonsFromPointers();
  };
  btn.addEventListener('pointerup', releaseBtn);
  btn.addEventListener('pointercancel', releaseBtn);
}

function updateAwakeUi(active: boolean): void {
  const on = keepAwake.isWanted();
  btnAwake.classList.toggle('is-on', on);
  btnAwake.textContent = on ? (active ? '☀️ Awake' : '☀️ Awake') : '🌙 Sleep OK';
  btnAwake.setAttribute('aria-pressed', String(on));
}

const keepAwake = new PhoneKeepAwake((active) => {
  updateAwakeUi(active);
});

window.addEventListener(
  'pointerdown',
  () => {
    buttonSfx.unlock();
    keepAwake.rearmFromGesture();
  },
  { passive: true }
);

btnAwake.addEventListener('click', () => {
  vibrate(10);
  buttonSfx.playClick('ui');
  void keepAwake.toggle().then(() => {
    updateAwakeUi(keepAwake.isActive());
  });
});

for (const card of seatCards) {
  card.addEventListener('click', () => {
    keepAwake.rearmFromGesture();
    const seatIndex = Number(card.dataset.seat);
    desiredSeat = seatIndex;
    showMessage(null);
    vibrate(15);
    buttonSfx.playClick('a');
    sendMsg({
      type: 'phone_claim_seat',
      seatIndex,
      nickname: nicknameInput.value.trim() || undefined,
    });
  });
}

btnFlip.addEventListener('click', () => {
  flippedLandscape = !flippedLandscape;
  screenGamepad.classList.toggle('flipped', flippedLandscape);
  vibrate(10);
  buttonSfx.playClick('ui');
});

btnLeave.addEventListener('click', () => {
  buttonSfx.playClick('b');
  resetAllInputs();
  desiredSeat = null;
  mySeat = null;
  sendMsg({ type: 'phone_release_seat' });
  switchScreen(false);
});

window.addEventListener('blur', resetAllInputs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) resetAllInputs();
});

// Periodic WebSocket keep-alive heartbeat so idle mobile Wi-Fi radios don't drop the controller
window.setInterval(() => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    sendMsg({ type: 'phone_hello', nickname: nicknameInput.value.trim() || undefined });
  }
}, 15000);

function connect(): void {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  setConnStatus('connecting', 'Connecting...');
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws`);

  ws.addEventListener('open', () => {
    setConnStatus('connected', 'Connected to TV');
    sendMsg({ type: 'phone_hello', nickname: nicknameInput.value.trim() || undefined });
    if (desiredSeat !== null) {
      sendMsg({
        type: 'phone_claim_seat',
        seatIndex: desiredSeat,
        nickname: nicknameInput.value.trim() || undefined,
      });
    }
  });

  ws.addEventListener('message', (ev) => {
    let msg: ServerToClientMessage;
    try {
      msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'room_info') {
      updateRoomUi(msg.roomCode, msg.seats);
    } else if (msg.type === 'seat_assigned') {
      if (msg.seatIndex !== null) {
        mySeat = msg.seatIndex;
        desiredSeat = msg.seatIndex;
        showMessage(null);
        switchScreen(true);
        if (lastSeats[mySeat]) {
          updateRoomUi(lastRoomCode, lastSeats);
        }
      } else {
        mySeat = null;
        if (msg.reason) showMessage(msg.reason);
        switchScreen(false);
      }
    } else if (msg.type === 'haptic_pulse') {
      handleHaptic(msg.pattern);
    }
  });

  ws.addEventListener('close', () => {
    setConnStatus('disconnected', 'Reconnecting...');
    reconnectTimer = window.setTimeout(connect, 1500);
  });
}

connect();
