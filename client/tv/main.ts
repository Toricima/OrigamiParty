import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { ClientToServerMessage, ServerToClientMessage } from '@shared/protocol';
import { SoundEngine } from './audio';
import { GameController } from './gameController';
import { InputManager } from './inputManager';
import { BoardScene } from './three/boardScene';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const audio = new SoundEngine();
const input = new InputManager();
const boardScene = new BoardScene(window.innerWidth / window.innerHeight);

const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(boardScene.scene, boardScene.camera);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.34,
  0.45,
  0.80
);
const outputPass = new OutputPass();

composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

let ws: WebSocket | null = null;
const connPill = document.getElementById('conn-pill')!;

function sendWs(msg: ClientToServerMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

const controller = new GameController(boardScene, input, audio, {
  onBroadcastRoomState: (seats, phase, turn, maxTurns, activeSeat) => {
    sendWs({ type: 'tv_room_state', seats, phase, turn, maxTurns, activeSeat });
  },
  onSendHaptic: (seatIndex, pattern) => {
    sendWs({ type: 'tv_haptic', seatIndex, pattern });
  },
});

const muteBtn = document.getElementById('btn-mute')!;
muteBtn.addEventListener('click', () => {
  audio.unlock();
  const nextMuted = !audio.isMuted();
  audio.setMuted(nextMuted);
  muteBtn.textContent = nextMuted ? '🔇 Muted' : '🔊 Sound On';
});

window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
window.addEventListener('keydown', () => audio.unlock(), { once: true });

document.addEventListener('pointerdown', (ev) => {
  const target = ev.target as HTMLElement | null;
  const btn = target?.closest('button');
  if (btn && !btn.disabled) {
    audio.playButtonClick();
  }
});

async function loadConnectionInfo(): Promise<void> {
  try {
    const res = await fetch('/api/connection-info');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = (await res.json()) as {
      roomCode: string;
      joinUrl: string;
      qrDataUrl: string;
    };
    const qrImg = document.getElementById('qr-img') as HTMLImageElement;
    const qrLoading = document.getElementById('qr-loading')!;
    qrImg.src = data.qrDataUrl;
    qrImg.style.display = 'block';
    qrLoading.style.display = 'none';
    document.getElementById('join-url-text')!.textContent = data.joinUrl;
    document.getElementById('room-code-text')!.textContent = data.roomCode;
  } catch {
    document.getElementById('join-url-text')!.textContent = `${location.origin}/controller`;
    document.getElementById('qr-loading')!.textContent = 'Start server for QR';
  }
}

function connectWs(): void {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${location.host}/ws`;
  ws = new WebSocket(url);

  ws.addEventListener('open', () => {
    connPill.textContent = '📡 Phones Ready';
    sendWs({ type: 'tv_register' });
    controller.broadcastRoomState();
  });

  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
      if (msg.type === 'phone_connected') {
        controller.onPhoneConnected(msg.seatIndex, msg.nickname);
      } else if (msg.type === 'phone_disconnected') {
        controller.onPhoneDisconnected(msg.seatIndex);
      } else if (msg.type === 'phone_input') {
        input.setPhoneInput(msg.seatIndex, msg.state);
      }
    } catch {
      // Ignore malformed payloads
    }
  });

  ws.addEventListener('close', () => {
    connPill.textContent = '📡 Reconnecting...';
    setTimeout(connectWs, 1500);
  });
}

void loadConnectionInfo();
connectWs();

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
  boardScene.resize(w, h);
  controller.getActiveMiniGame()?.resize(w, h);
});

let lastTime = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const elapsed = now / 1000;

  controller.update(dt, elapsed);

  const mg = controller.getActiveMiniGame();
  const showMiniGameScene =
    mg !== null &&
    (controller.phase === 'minigame_intro' ||
      controller.phase === 'minigame_play' ||
      controller.phase === 'minigame_results');

  if (showMiniGameScene && mg) {
    renderPass.scene = mg.scene;
    renderPass.camera = mg.camera;
  } else {
    renderPass.scene = boardScene.scene;
    renderPass.camera = boardScene.camera;
  }

  composer.render();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
