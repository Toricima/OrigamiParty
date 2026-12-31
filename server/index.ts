import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { VILLAGERS } from '../shared/catalog';
import type {
  ClientToServerMessage,
  SeatSummary,
  ServerToClientMessage,
} from '../shared/protocol';
import { isValidRoomStatePayload } from '../shared/validation';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_CLIENT = path.join(ROOT_DIR, 'dist', 'client');

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.argv.includes('--prod');

function pickBestLanIp(): string {
  const ifaces = os.networkInterfaces();
  let bestIp = 'localhost';
  let bestScore = -1;

  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs) continue;
    const lower = name.toLowerCase();
    const isVirtual =
      lower.includes('vethernet') ||
      lower.includes('wsl') ||
      lower.includes('docker') ||
      lower.includes('virtual') ||
      lower.includes('vmware') ||
      lower.includes('loopback');

    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue;

      let score = 1;
      if (addr.address.startsWith('192.168.')) score = 30;
      else if (addr.address.startsWith('10.')) score = 20;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(addr.address)) score = 15;
      if (isVirtual) score -= 25;
      if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan')) score += 10;
      if (lower.includes('ethernet')) score += 5;

      if (score > bestScore) {
        bestScore = score;
        bestIp = addr.address;
      }
    }
  }
  return bestIp;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const HOST_IP = pickBestLanIp();
const ROOM_CODE = generateRoomCode();
const JOIN_URL = IS_PROD
  ? `http://${HOST_IP}:${PORT}/controller`
  : `http://${HOST_IP}:5173/controller`;

let cachedQrDataUrl: string | null = null;
async function getQrDataUrl(): Promise<string> {
  if (!cachedQrDataUrl) {
    cachedQrDataUrl = await QRCode.toDataURL(JOIN_URL, {
      margin: 1,
      width: 280,
      color: { dark: '#2c3e50', light: '#fffdf7' },
    });
  }
  return cachedQrDataUrl;
}

const app = express();

app.get('/api/connection-info', async (_req, res) => {
  try {
    const qrDataUrl = await getQrDataUrl();
    res.json({
      roomCode: ROOM_CODE,
      joinUrl: JOIN_URL,
      qrDataUrl,
      hostIp: HOST_IP,
      port: PORT,
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

if (IS_PROD) {
  app.use(express.static(DIST_CLIENT));
  app.get('/controller', (_req, res) => {
    res.sendFile(path.join(DIST_CLIENT, 'controller', 'index.html'));
  });
  app.get('/controller/*', (_req, res) => {
    res.sendFile(path.join(DIST_CLIENT, 'controller', 'index.html'));
  });
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_CLIENT, 'index.html'));
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

let tvSocket: WebSocket | null = null;
const phoneSeats = new Map<number, { ws: WebSocket; nickname: string }>();
const socketToSeat = new Map<WebSocket, number>();
const allPhones = new Set<WebSocket>();

let roomState: {
  seats: SeatSummary[];
  phase: string;
  turn: number;
  maxTurns: number;
  activeSeat: number;
} = {
  seats: VILLAGERS.map((v, seatIndex) => ({
    seatIndex,
    villagerId: v.id,
    name: v.name,
    color: v.color,
    emoji: v.emoji,
    mode: seatIndex === 0 ? 'keyboard' : 'ai',
    coins: 12,
    plushiePoints: 0,
    plushieCount: 0,
    isActiveTurn: false,
  })),
  phase: 'lobby',
  turn: 1,
  maxTurns: 10,
  activeSeat: 0,
};

function sendJson(ws: WebSocket | null, msg: ServerToClientMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function buildRoomInfo(): ServerToClientMessage {
  return {
    type: 'room_info',
    roomCode: ROOM_CODE,
    joinUrl: JOIN_URL,
    seats: roomState.seats,
    phase: roomState.phase,
    turn: roomState.turn,
    maxTurns: roomState.maxTurns,
    activeSeat: roomState.activeSeat,
  };
}

function broadcastRoomInfoToPhones(): void {
  const payload = buildRoomInfo();
  for (const ws of allPhones) {
    sendJson(ws, payload);
  }
}

function releaseSeatForSocket(ws: WebSocket): void {
  const seatIndex = socketToSeat.get(ws);
  if (seatIndex === undefined) return;
  socketToSeat.delete(ws);
  const current = phoneSeats.get(seatIndex);
  if (current && current.ws === ws) {
    phoneSeats.delete(seatIndex);
    if (roomState.seats[seatIndex]) {
      roomState.seats[seatIndex] = {
        ...roomState.seats[seatIndex],
        mode: 'ai',
        connectedName: undefined,
      };
    }
    sendJson(tvSocket, { type: 'phone_disconnected', seatIndex });
    broadcastRoomInfoToPhones();
  }
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg: ClientToServerMessage;
    try {
      msg = JSON.parse(String(raw)) as ClientToServerMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'tv_register': {
        if (tvSocket && tvSocket !== ws && tvSocket.readyState === WebSocket.OPEN) {
          tvSocket.close(1000, 'Replaced by new TV connection');
        }
        tvSocket = ws;
        allPhones.delete(ws);
        sendJson(tvSocket, buildRoomInfo());
        for (const [seatIndex, info] of phoneSeats.entries()) {
          sendJson(tvSocket, {
            type: 'phone_connected',
            seatIndex,
            nickname: info.nickname,
          });
        }
        break;
      }

      case 'tv_room_state': {
        if (!isValidRoomStatePayload(msg)) {
          return;
        }
        roomState = {
          seats: msg.seats,
          phase: msg.phase,
          turn: msg.turn,
          maxTurns: msg.maxTurns,
          activeSeat: msg.activeSeat,
        };
        broadcastRoomInfoToPhones();
        break;
      }

      case 'tv_haptic': {
        const owner = phoneSeats.get(msg.seatIndex);
        if (owner) {
          sendJson(owner.ws, { type: 'haptic_pulse', pattern: msg.pattern });
        }
        break;
      }

      case 'phone_hello': {
        allPhones.add(ws);
        sendJson(ws, buildRoomInfo());
        break;
      }

      case 'phone_claim_seat': {
        allPhones.add(ws);
        const idx = msg.seatIndex;
        if (idx < 0 || idx > 3) {
          sendJson(ws, { type: 'seat_assigned', seatIndex: null, reason: 'Invalid seat' });
          return;
        }
        const existing = phoneSeats.get(idx);
        if (existing && existing.ws !== ws) {
          sendJson(ws, { type: 'seat_assigned', seatIndex: null, reason: 'Seat already taken' });
          return;
        }

        releaseSeatForSocket(ws);
        const nickname = (msg.nickname || '').trim().slice(0, 14) || `Phone ${idx + 1}`;
        phoneSeats.set(idx, { ws, nickname });
        socketToSeat.set(ws, idx);

        if (roomState.seats[idx]) {
          roomState.seats[idx] = {
            ...roomState.seats[idx],
            mode: 'phone',
            connectedName: nickname,
          };
        }

        sendJson(ws, { type: 'seat_assigned', seatIndex: idx });
        sendJson(tvSocket, { type: 'phone_connected', seatIndex: idx, nickname });
        broadcastRoomInfoToPhones();
        break;
      }

      case 'phone_release_seat': {
        releaseSeatForSocket(ws);
        sendJson(ws, { type: 'seat_assigned', seatIndex: null });
        break;
      }

      case 'phone_input': {
        const seatIndex = socketToSeat.get(ws);
        if (seatIndex !== undefined) {
          sendJson(tvSocket, { type: 'phone_input', seatIndex, state: msg.state });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (tvSocket === ws) tvSocket = null;
    allPhones.delete(ws);
    releaseSeatForSocket(ws);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🧸 Plushie Permits! server listening on http://0.0.0.0:${PORT}`);
  console.log(`📺 TV URL:         http://${HOST_IP}:${IS_PROD ? PORT : 5173}/`);
  console.log(`📱 Phone Join URL: ${JOIN_URL}  (Room: ${ROOM_CODE})\n`);
});
