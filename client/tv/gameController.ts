import {
  CLAW_BOOTH_PADS,
  LEGENDARY_VAULT_PADS,
  getSpace,
  pickNextClawPad,
  shortestBoardDistance,
} from '@shared/board';
import {
  BOARD_ITEMS,
  CLAW_BOOTH_COST,
  DECREE_DECK,
  ITEM_SHOP_ORDER,
  LEGENDARY_VAULT_COST,
  MAYOR_BLUE_QUIPS,
  MAYOR_RED_QUIPS,
  MINIGAME_META,
  VILLAGERS,
} from '@shared/catalog';
import type { ControllerState, HapticPattern, SeatControlMode, SeatSummary } from '@shared/protocol';
import {
  calculateComedyAwards,
  computeMiniGameTeams,
  createInitialPlayers,
  getPlushieScore,
  pickPlushieByRarity,
  rankPlayers,
  resolveTurnOrderRolls,
  rollClawPlushie,
  selectMiniGameForCategory,
} from '@shared/rules';
import { getClawCost, getUsableItems } from '@shared/validation';
import type {
  BoardItemId,
  GamePhase,
  MiniGameId,
  MiniGameResult,
  MiniGameTeams,
  PlayerState,
  PlushieDefinition,
} from '@shared/types';
import type { SoundEngine } from './audio';
import type { InputManager } from './inputManager';
import { createMiniGame } from './minigames/minigameManager';
import type { MiniGameHudSnapshot, MiniGameInstance } from './minigames/types';
import type { BoardScene } from './three/boardScene';

export interface GameControllerCallbacks {
  onBroadcastRoomState: (
    seats: SeatSummary[],
    phase: GamePhase,
    turn: number,
    maxTurns: number,
    activeSeat: number
  ) => void;
  onSendHaptic: (seatIndex: number, pattern: HapticPattern) => void;
}

interface PendingChoice {
  seatIndex: number;
  title: string;
  subtitle?: string;
  options: Array<{
    id: string;
    label: string;
    sub?: string;
    disabled?: boolean;
  }>;
  selectedIndex: number;
  allowCancel?: boolean;
  resolve: (choiceId: string | null) => void;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class GameController {
  public players: PlayerState[] = createInitialPlayers();
  public phase: GamePhase = 'lobby';
  public turn = 1;
  public maxTurns = 10;
  public activeSeat = 0;
  private turnOrder: number[] = [0, 1, 2, 3];
  private turnOrderLocked = false;

  private clawSpaceId = CLAW_BOOTH_PADS[0];
  private flashSaleActive = false;
  private vaultSpaceId: number | null = null;
  private recentMiniGames: MiniGameId[] = [];
  private activeMiniGame: MiniGameInstance | null = null;
  private practiceMode = false;
  private matchRunId = 0;

  private pendingChoice: PendingChoice | null = null;
  private shopState: {
    seatIndex: number;
    stock: BoardItemId[];
    selectedIdx: number;
    resolve: (chosenIdx: number | null) => void;
  } | null = null;
  private forkState: {
    seatIndex: number;
    fromSpaceId: number;
    options: number[];
    selectedIdx: number;
    resolve: (nextId: number) => void;
  } | null = null;
  private diceAwaitResolve: (() => void) | null = null;
  private diceAwaitSeat = -1;
  private mgReadyResolve: (() => void) | null = null;

  private lobbyOverlay = document.getElementById('lobby-overlay')!;
  private lobbySeatsEl = document.getElementById('lobby-seats')!;
  private matchHudEl = document.getElementById('match-hud')!;
  private turnTextEl = document.getElementById('turn-text')!;
  private eventPillEl = document.getElementById('event-pill')!;
  private mayorBubbleEl = document.getElementById('mayor-bubble')!;
  private mayorSpeakerEl = document.getElementById('mayor-speaker')!;
  private mayorTextEl = document.getElementById('mayor-text')!;
  private stampOverlayEl = document.getElementById('stamp-overlay')!;
  private stampBadgeEl = document.getElementById('stamp-badge')!;
  private actionModalEl = document.getElementById('action-modal')!;
  private actionCardEl = document.getElementById('action-card')!;
  private forkHintEl = document.getElementById('fork-hint')!;
  private mgHudEl = document.getElementById('mg-hud')!;
  private mgTitlePillEl = document.getElementById('mg-title-pill')!;
  private mgTimerPillEl = document.getElementById('mg-timer-pill')!;
  private mgCatPillEl = document.getElementById('mg-cat-pill')!;
  private mgBannerEl = document.getElementById('mg-banner')!;
  private practiceModalEl = document.getElementById('practice-modal')!;

  constructor(
    private boardScene: BoardScene,
    private input: InputManager,
    private audio: SoundEngine,
    private callbacks: GameControllerCallbacks
  ) {
    this.boardScene.setClawBoothSpace(this.clawSpaceId, false);
    this.boardScene.syncPlayers(this.players);
    this.boardScene.setCameraMode('overview');
    this.syncInputModes();
    this.bindLobbyDom();
    this.bindForkCanvasClick();
    this.renderLobbySeats();
    this.renderPlayerHud();
  }

  private bindForkCanvasClick(): void {
    const canvas = document.getElementById('game-canvas');
    if (!canvas) return;
    canvas.addEventListener('pointerdown', (ev: PointerEvent) => {
      const fs = this.forkState;
      if (!fs) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      const hitIdx = this.boardScene.pickForkArrowAtNdc(ndcX, ndcY);
      if (hitIdx === null || hitIdx < 0 || hitIdx >= fs.options.length) return;
      if (hitIdx === fs.selectedIdx) {
        const chosen = fs.options[fs.selectedIdx];
        const resolve = fs.resolve;
        this.forkState = null;
        this.boardScene.hideForkArrows();
        this.forkHintEl.classList.add('hidden');
        resolve(chosen);
      } else {
        fs.selectedIdx = hitIdx;
        this.boardScene.showForkArrows(fs.fromSpaceId, fs.options, fs.selectedIdx);
        this.boardScene.facePlayerTowardSpace(fs.seatIndex, fs.options[fs.selectedIdx]);
        this.audio.playDiceTick();
      }
    });
  }

  public getActiveMiniGame(): MiniGameInstance | null {
    return this.activeMiniGame;
  }

  public getSeatSummaries(): SeatSummary[] {
    return this.players.map((p) => ({
      seatIndex: p.seatIndex,
      villagerId: p.villagerId,
      name: p.connectedName ? `${p.name} (${p.connectedName})` : p.name,
      color: p.color,
      emoji: p.emoji,
      mode: p.mode,
      connectedName: p.connectedName,
      coins: p.coins,
      plushiePoints: getPlushieScore(p.plushies),
      plushieCount: p.plushies.length,
      isActiveTurn: this.phase !== 'lobby' && this.activeSeat === p.seatIndex,
    }));
  }

  public broadcastRoomState(): void {
    this.callbacks.onBroadcastRoomState(
      this.getSeatSummaries(),
      this.phase,
      this.turn,
      this.maxTurns,
      this.activeSeat
    );
  }

  public onPhoneConnected(seatIndex: number, nickname: string): void {
    const p = this.players[seatIndex];
    if (!p) return;
    p.mode = 'phone';
    p.connectedName = nickname || undefined;
    this.syncInputModes();
    this.renderLobbySeats();
    this.renderPlayerHud();
    this.broadcastRoomState();
    this.audio.playCoin();
  }

  public onPhoneDisconnected(seatIndex: number): void {
    const p = this.players[seatIndex];
    if (!p) return;
    if (p.mode === 'phone') {
      p.mode = 'ai';
      p.connectedName = undefined;
      this.input.clearPhoneSeat(seatIndex);
      this.syncInputModes();
      this.renderLobbySeats();
      this.renderPlayerHud();
      this.broadcastRoomState();
    }
  }

  public setMaxTurns(turns: number): void {
    this.maxTurns = turns;
    document.querySelectorAll<HTMLButtonElement>('.turn-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.turns) === turns);
    });
    this.broadcastRoomState();
  }

  public update(dt: number, elapsed: number): void {
    this.input.poll();

    if (this.phase === 'lobby') {
      this.boardScene.update(dt, elapsed);

      const newGamepad = this.input.pollUnassignedGamepadPress();
      if (newGamepad !== null) {
        const aiSeat = this.players.find((p) => p.mode === 'ai');
        if (aiSeat) {
          aiSeat.mode = 'gamepad';
          aiSeat.connectedName = `Pad ${newGamepad + 1}`;
          this.input.assignGamepadToSeat(newGamepad, aiSeat.seatIndex);
          this.syncInputModes();
          this.renderLobbySeats();
          this.broadcastRoomState();
          this.audio.playCoin();
        }
      }

      if (this.practiceModalEl.classList.contains('hidden')) {
        if (this.input.anyJustPressed('a')) {
          void this.startMatch();
        }
      }
      return;
    }

    if (this.phase === 'minigame_play' && this.activeMiniGame) {
      const inputs: ControllerState[] = [0, 1, 2, 3].map((i) => this.input.getInput(i));
      const snap = this.activeMiniGame.update(dt, inputs);
      this.renderMiniGameHud(snap);
      return;
    }

    this.boardScene.update(dt, elapsed);

    if (this.diceAwaitResolve && this.diceAwaitSeat >= 0) {
      if (this.input.justPressed(this.diceAwaitSeat, 'a')) {
        const fn = this.diceAwaitResolve;
        this.diceAwaitResolve = null;
        this.diceAwaitSeat = -1;
        fn();
      }
    }

    if (this.mgReadyResolve) {
      for (const p of this.players) {
        if (p.mode !== 'ai' && this.input.justPressed(p.seatIndex, 'a')) {
          const fn = this.mgReadyResolve;
          this.mgReadyResolve = null;
          fn();
          break;
        }
      }
    }

    if (this.forkState) {
      const fs = this.forkState;
      if (
        this.input.justPressed(fs.seatIndex, 'left') ||
        this.input.justPressed(fs.seatIndex, 'up')
      ) {
        fs.selectedIdx = (fs.selectedIdx + fs.options.length - 1) % fs.options.length;
        this.boardScene.showForkArrows(fs.fromSpaceId, fs.options, fs.selectedIdx);
        this.boardScene.facePlayerTowardSpace(fs.seatIndex, fs.options[fs.selectedIdx]);
        this.audio.playDiceTick();
      } else if (
        this.input.justPressed(fs.seatIndex, 'right') ||
        this.input.justPressed(fs.seatIndex, 'down')
      ) {
        fs.selectedIdx = (fs.selectedIdx + 1) % fs.options.length;
        this.boardScene.showForkArrows(fs.fromSpaceId, fs.options, fs.selectedIdx);
        this.boardScene.facePlayerTowardSpace(fs.seatIndex, fs.options[fs.selectedIdx]);
        this.audio.playDiceTick();
      } else if (this.input.justPressed(fs.seatIndex, 'a')) {
        const chosen = fs.options[fs.selectedIdx];
        const resolve = fs.resolve;
        this.forkState = null;
        this.boardScene.hideForkArrows();
        this.forkHintEl.classList.add('hidden');
        resolve(chosen);
      }
    }

    if (this.shopState) {
      const ss = this.shopState;
      const totalCards = ss.stock.length + 1;
      if (
        this.input.justPressed(ss.seatIndex, 'left') ||
        this.input.justPressed(ss.seatIndex, 'up')
      ) {
        ss.selectedIdx = (ss.selectedIdx + totalCards - 1) % totalCards;
        this.boardScene.setShopSelectedIndex(ss.selectedIdx);
        this.audio.playDiceTick();
        this.updateShopCardSelection();
      } else if (
        this.input.justPressed(ss.seatIndex, 'right') ||
        this.input.justPressed(ss.seatIndex, 'down')
      ) {
        ss.selectedIdx = (ss.selectedIdx + 1) % totalCards;
        this.boardScene.setShopSelectedIndex(ss.selectedIdx);
        this.audio.playDiceTick();
        this.updateShopCardSelection();
      } else if (this.input.justPressed(ss.seatIndex, 'a')) {
        if (ss.selectedIdx >= ss.stock.length) {
          const resolve = ss.resolve;
          this.shopState = null;
          this.hideActionModal();
          resolve(null);
        } else {
          const player = this.players[ss.seatIndex];
          const item = BOARD_ITEMS[ss.stock[ss.selectedIdx]];
          if (player.coins >= item.cost) {
            const chosen = ss.selectedIdx;
            const resolve = ss.resolve;
            this.shopState = null;
            this.hideActionModal();
            resolve(chosen);
          } else {
            this.audio.playNegative();
          }
        }
      } else if (this.input.justPressed(ss.seatIndex, 'b')) {
        const resolve = ss.resolve;
        this.shopState = null;
        this.hideActionModal();
        resolve(null);
      }
    }

    if (this.pendingChoice) {
      const pc = this.pendingChoice;
      const len = pc.options.length;
      if (
        this.input.justPressed(pc.seatIndex, 'up') ||
        this.input.justPressed(pc.seatIndex, 'left')
      ) {
        pc.selectedIndex = (pc.selectedIndex + len - 1) % len;
        this.audio.playDiceTick();
        this.renderChoiceModal();
      } else if (
        this.input.justPressed(pc.seatIndex, 'down') ||
        this.input.justPressed(pc.seatIndex, 'right')
      ) {
        pc.selectedIndex = (pc.selectedIndex + 1) % len;
        this.audio.playDiceTick();
        this.renderChoiceModal();
      } else if (this.input.justPressed(pc.seatIndex, 'a')) {
        const opt = pc.options[pc.selectedIndex];
        if (opt && !opt.disabled) {
          const resolve = pc.resolve;
          this.pendingChoice = null;
          this.hideActionModal();
          resolve(opt.id);
        } else {
          this.audio.playNegative();
        }
      } else if (pc.allowCancel && this.input.justPressed(pc.seatIndex, 'b')) {
        const resolve = pc.resolve;
        this.pendingChoice = null;
        this.hideActionModal();
        resolve(null);
      }
    }
  }

  private bindLobbyDom(): void {
    document.querySelectorAll<HTMLButtonElement>('.turn-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playDiceTick();
        this.setMaxTurns(Number(btn.dataset.turns) || 10);
      });
    });

    document.getElementById('btn-start-match')?.addEventListener('click', () => {
      this.audio.unlock();
      void this.startMatch();
    });

    document.getElementById('btn-practice-mg')?.addEventListener('click', () => {
      this.audio.unlock();
      this.practiceModalEl.classList.remove('hidden');
    });

    document.getElementById('btn-close-practice')?.addEventListener('click', () => {
      this.practiceModalEl.classList.add('hidden');
    });

    document.querySelectorAll<HTMLButtonElement>('.practice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const mgId = btn.dataset.mg as MiniGameId;
        this.practiceModalEl.classList.add('hidden');
        void this.runPracticeMiniGame(mgId);
      });
    });
  }

  private syncInputModes(): void {
    this.input.setSeatModes(this.players.map((p) => p.mode as SeatControlMode));
  }

  private renderLobbySeats(): void {
    this.lobbySeatsEl.innerHTML = '';
    for (const p of this.players) {
      const meta = VILLAGERS[p.seatIndex];
      const el = document.createElement('div');
      el.className = `seat-tile ${p.mode !== 'ai' ? 'human' : ''}`;
      const modeLabel =
        p.mode === 'phone'
          ? `📱 Phone${p.connectedName ? `: ${p.connectedName}` : ''}`
          : p.mode === 'gamepad'
            ? `🎮 ${p.connectedName || 'Gamepad'}`
            : p.mode === 'keyboard'
              ? '⌨️ Keyboard (P1)'
              : `🤖 AI (${meta.personality})`;

      el.innerHTML = `
        <div class="seat-emoji" style="background:${p.color}33">${p.emoji}</div>
        <div class="seat-info">
          <div class="seat-name">${p.name}</div>
          <div class="seat-sub">${meta.title}</div>
          <span class="seat-pill">${modeLabel}</span>
        </div>
      `;

      el.addEventListener('click', () => {
        this.audio.unlock();
        if (p.mode === 'phone') return;
        if (p.mode === 'keyboard') {
          p.mode = 'ai';
        } else {
          for (const other of this.players) {
            if (other.mode === 'keyboard') other.mode = 'ai';
          }
          p.mode = 'keyboard';
        }
        this.syncInputModes();
        this.renderLobbySeats();
        this.broadcastRoomState();
        this.audio.playDiceTick();
      });

      this.lobbySeatsEl.appendChild(el);
    }
  }

  private renderPlayerHud(): void {
    this.turnTextEl.textContent = `TURN ${this.turn} / ${this.maxTurns}`;
    if (this.flashSaleActive) {
      this.eventPillEl.textContent = '✨ FLASH SALE: 10c CLAW!';
      this.eventPillEl.classList.remove('hidden');
    } else if (this.vaultSpaceId !== null) {
      this.eventPillEl.textContent = '👑 LEGENDARY VAULT OPEN!';
      this.eventPillEl.classList.remove('hidden');
    } else {
      this.eventPillEl.classList.add('hidden');
    }

    for (const p of this.players) {
      const card = document.getElementById(`player-card-${p.seatIndex}`);
      if (!card) continue;
      card.classList.toggle('active-turn', this.phase !== 'lobby' && this.activeSeat === p.seatIndex);

      const modeIcon =
        p.mode === 'phone'
          ? '📱'
          : p.mode === 'gamepad'
            ? '🎮'
            : p.mode === 'keyboard'
              ? '⌨️'
              : '🤖';
      const score = getPlushieScore(p.plushies);

      const plushPips =
        p.plushies.length > 0
          ? p.plushies
              .slice(-5)
              .map(
                (pl) =>
                  `<span class="plush-pip ${pl.rarity}" title="${pl.name} (${pl.points}pt)">${pl.emoji}${pl.points > 1 ? `+${pl.points}` : ''}</span>`
              )
              .join('')
          : '<span style="opacity:.48;font-size:12px">No plushies yet</span>';

      const itemIcons = p.items
        .map((id) => `<span title="${BOARD_ITEMS[id].name}">${BOARD_ITEMS[id].emoji}</span>`)
        .join('');

      const orderPos = this.turnOrderLocked ? this.turnOrder.indexOf(p.seatIndex) : -1;
      const orderLabels = ['1ST', '2ND', '3RD', '4TH'];
      const orderBadge =
        orderPos >= 0
          ? `<span class="order-badge order-${orderPos + 1}">${orderLabels[orderPos]}</span>`
          : '';

      card.innerHTML = `
        <div class="pc-top">
          <div class="pc-avatar" style="background:${p.color}44">${p.emoji}</div>
          <div class="pc-meta">
            <div class="pc-name-row">
              <span class="pc-name">${orderBadge}${p.connectedName || p.name}<span class="align-dot ${p.roundAlignment}"></span></span>
              <span class="pc-mode">${modeIcon} ${p.mode.toUpperCase()}</span>
            </div>
            <div class="pc-stats">
              <span class="stat-coins">🪙 ${p.coins}</span>
              <span class="stat-plush">🧸 ${score} pt${score === 1 ? '' : 's'}</span>
            </div>
          </div>
        </div>
        <div class="pc-bottom">
          <div class="pc-plush-shelf">${plushPips}</div>
          <div class="pc-items">${p.activeClawMagnet ? '🧲' : ''}${itemIcons}</div>
        </div>
      `;
    }
  }

  private async showMayor(text: string, durationMs = 2100, speaker = 'MAYOR BARNABY'): Promise<void> {
    this.mayorSpeakerEl.textContent = speaker;
    this.mayorTextEl.textContent = text;
    this.mayorBubbleEl.classList.remove('hidden');
    this.audio.playBabble(speaker === 'MAYOR BARNABY' ? 320 : 460, 6);
    await sleep(durationMs);
    this.mayorBubbleEl.classList.add('hidden');
  }

  private async showStamp(text: string, durationMs = 1150): Promise<void> {
    this.stampBadgeEl.textContent = text;
    this.stampOverlayEl.classList.remove('hidden');
    this.audio.playStamp();
    await sleep(durationMs);
    this.stampOverlayEl.classList.add('hidden');
  }

  private showActionHtml(html: string, options?: { bottomDocked?: boolean }): void {
    const docked = Boolean(options?.bottomDocked);
    this.actionModalEl.classList.toggle('bottom-docked', docked);
    this.matchHudEl.classList.toggle('shopping-active', docked);
    this.actionCardEl.innerHTML = html;
    this.actionModalEl.classList.remove('hidden');
  }

  private hideActionModal(): void {
    this.actionModalEl.classList.add('hidden');
    this.actionModalEl.classList.remove('bottom-docked');
    this.matchHudEl.classList.remove('shopping-active');
  }

  private promptChoice(
    seatIndex: number,
    title: string,
    subtitle: string | undefined,
    options: PendingChoice['options'],
    allowCancel = false
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const firstEnabled = Math.max(
        0,
        options.findIndex((o) => !o.disabled)
      );
      this.pendingChoice = {
        seatIndex,
        title,
        subtitle,
        options,
        selectedIndex: firstEnabled,
        allowCancel,
        resolve,
      };
      this.renderChoiceModal();
    });
  }

  private renderChoiceModal(): void {
    const pc = this.pendingChoice;
    if (!pc) return;
    const p = this.players[pc.seatIndex];
    this.showActionHtml(`
      <h2>${p.emoji} ${pc.title}</h2>
      ${pc.subtitle ? `<p>${pc.subtitle}</p>` : ''}
      <div class="choice-list">
        ${pc.options
          .map(
            (opt, idx) => `
          <button class="choice-btn ${idx === pc.selectedIndex ? 'selected' : ''}" data-idx="${idx}" ${opt.disabled ? 'disabled' : ''}>
            <span>${opt.label}</span>
            ${opt.sub ? `<span style="opacity:.75;font-size:14px">${opt.sub}</span>` : ''}
          </button>
        `
          )
          .join('')}
      </div>
      <div style="margin-top:10px;font-size:13px;font-weight:800;opacity:.7">
        D-Pad: Select • A / Click: Confirm${pc.allowCancel ? ' • B: Skip' : ''}
      </div>
    `);

    this.actionCardEl.querySelectorAll<HTMLButtonElement>('.choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.pendingChoice) return;
        const idx = Number(btn.dataset.idx);
        const opt = this.pendingChoice.options[idx];
        if (!opt || opt.disabled) return;
        const resolve = this.pendingChoice.resolve;
        this.pendingChoice = null;
        this.hideActionModal();
        resolve(opt.id);
      });
    });
  }

  private promptFork(seatIndex: number, fromSpaceId: number, options: number[]): Promise<number> {
    return new Promise((resolve) => {
      this.hideActionModal();
      this.forkState = {
        seatIndex,
        fromSpaceId,
        options,
        selectedIdx: 0,
        resolve,
      };
      this.boardScene.showForkArrows(fromSpaceId, options, 0);
      this.boardScene.facePlayerTowardSpace(seatIndex, options[0]);
      const p = this.players[seatIndex];
      this.forkHintEl.innerHTML = `${p.emoji} <strong>${p.name}</strong> &nbsp;•&nbsp; ⬅️➡️ Aim Arrow &nbsp;•&nbsp; <strong>A / SPACE</strong> Go`;
      this.forkHintEl.classList.remove('hidden');
    });
  }

  private async startMatch(): Promise<void> {
    this.audio.unlock();
    this.practiceMode = false;
    const runId = ++this.matchRunId;

    const prevModes = this.players.map((p) => ({ mode: p.mode, connectedName: p.connectedName }));
    this.players = createInitialPlayers();
    this.players.forEach((p, idx) => {
      p.mode = prevModes[idx].mode;
      p.connectedName = prevModes[idx].connectedName;
    });

    this.turn = 1;
    this.activeSeat = 0;
    this.turnOrder = [0, 1, 2, 3];
    this.turnOrderLocked = false;
    this.clawSpaceId = CLAW_BOOTH_PADS[0];
    this.flashSaleActive = false;
    this.vaultSpaceId = null;
    this.recentMiniGames = [];

    this.boardScene.clearPodium();
    this.boardScene.setClawBoothSpace(this.clawSpaceId, false);
    this.boardScene.setVaultSpace(null);
    this.boardScene.syncPlayers(this.players);

    this.lobbyOverlay.classList.add('hidden');
    this.matchHudEl.classList.remove('hidden');
    this.phase = 'turn_order';
    this.renderPlayerHud();
    this.broadcastRoomState();
    this.audio.startMusic('board');

    await this.showMayor(
      'HAPPY NEW YEAR, CITIZENS! First, everyone rolls the dice to decide TURN ORDER—highest roll starts first!',
      2500
    );

    if (this.matchRunId !== runId) return;
    await this.runTurnOrderRollOff(runId);

    for (let t = 1; t <= this.maxTurns; t++) {
      if (this.matchRunId !== runId) return;
      this.turn = t;
      for (const p of this.players) p.roundAlignment = 'neutral';
      this.flashSaleActive = false;
      this.boardScene.setClawBoothSpace(this.clawSpaceId, false);
      this.renderPlayerHud();

      if (t % 5 === 0 || (this.maxTurns >= 5 && t === this.maxTurns)) {
        await this.triggerMunicipalVaultEvent();
      }

      for (const seat of this.turnOrder) {
        if (this.matchRunId !== runId) return;
        this.activeSeat = seat;
        this.renderPlayerHud();
        this.broadcastRoomState();
        await this.runSingleTurn(seat);
      }

      if (this.matchRunId !== runId) return;
      const alignments = this.players.map((p) => p.roundAlignment);
      const teams = computeMiniGameTeams(alignments);
      const mgId = selectMiniGameForCategory(teams.category, this.recentMiniGames);
      this.recentMiniGames.push(mgId);
      await this.runMiniGameSequence(mgId, teams);
    }

    if (this.matchRunId !== runId) return;
    await this.runAwardsAndPodium();
  }

  private async rollSingleOrderDie(seatIndex: number, isTieBreaker: boolean): Promise<number> {
    const p = this.players[seatIndex];
    this.activeSeat = seatIndex;
    this.renderPlayerHud();
    this.broadcastRoomState();
    this.boardScene.setCameraMode('follow', seatIndex);
    this.boardScene.showDice(seatIndex, true, undefined, undefined, 1);
    this.callbacks.onSendHaptic(seatIndex, 'turn');

    if (p.mode === 'ai') {
      await sleep(480);
    } else {
      this.showActionHtml(`
        <h2>${p.emoji} ${p.name} — ${isTieBreaker ? 'Tie-Breaker Roll!' : 'Roll for Turn Order!'}</h2>
        <p>Highest roll starts 1st! Press <strong>A / SPACE</strong> (or click) to jump &amp; bonk!</p>
        <button id="btn-roll-now" class="btn-primary-big">🎲 ROLL FOR ORDER!</button>
      `);
      await new Promise<void>((resolve) => {
        this.diceAwaitSeat = seatIndex;
        this.diceAwaitResolve = resolve;
        document.getElementById('btn-roll-now')?.addEventListener('click', () => {
          if (this.diceAwaitResolve) {
            const fn = this.diceAwaitResolve;
            this.diceAwaitResolve = null;
            this.diceAwaitSeat = -1;
            fn();
          }
        });
      });
      this.hideActionModal();
    }

    const roll = 1 + Math.floor(Math.random() * 6);
    this.audio.playHop();
    await this.boardScene.playDiceHitAnimation(seatIndex, roll, undefined, () =>
      this.audio.playDiceLand()
    );
    await this.showStamp(`${p.name.toUpperCase()}: ${roll}!`, 620);
    this.boardScene.hideDice();
    return roll;
  }

  private async resolveOrderRecursive(
    seats: number[],
    runId: number,
    isTieBreaker: boolean,
    displayRolls: Map<number, { initial: number; tieBreaker?: number }>
  ): Promise<number[]> {
    if (seats.length <= 1) return [...seats];

    const rolls: Array<{ seatIndex: number; roll: number }> = [];
    for (const seat of seats) {
      if (this.matchRunId !== runId) return seats;
      const roll = await this.rollSingleOrderDie(seat, isTieBreaker);
      rolls.push({ seatIndex: seat, roll });
      const prev = displayRolls.get(seat);
      if (isTieBreaker && prev) {
        displayRolls.set(seat, { initial: prev.initial, tieBreaker: roll });
      } else {
        displayRolls.set(seat, { initial: roll });
      }
    }

    const { orderedSeats, tiedGroups } = resolveTurnOrderRolls(rolls);
    if (tiedGroups.length === 0) return orderedSeats;

    const finalOrder: number[] = [];
    let idx = 0;
    while (idx < orderedSeats.length) {
      const seat = orderedSeats[idx];
      const tieGroup = tiedGroups.find((g) => g.includes(seat));
      if (tieGroup) {
        const names = tieGroup.map((s) => this.players[s].name).join(' & ');
        await this.showStamp('TIE-BREAKER!', 850);
        await this.showMayor(`${names} rolled a tie! Quick tie-breaker roll!`, 1450);
        const resolvedSub = await this.resolveOrderRecursive(tieGroup, runId, true, displayRolls);
        finalOrder.push(...resolvedSub);
        idx += tieGroup.length;
      } else {
        finalOrder.push(seat);
        idx += 1;
      }
    }
    return finalOrder;
  }

  private async runTurnOrderRollOff(runId: number): Promise<void> {
    this.phase = 'turn_order';
    this.turnTextEl.textContent = 'TURN ORDER ROLL';
    const finalRolls = new Map<number, { initial: number; tieBreaker?: number }>();
    const finalOrder = await this.resolveOrderRecursive([0, 1, 2, 3], runId, false, finalRolls);
    if (this.matchRunId !== runId) return;

    this.turnOrder = finalOrder;
    this.turnOrderLocked = true;
    this.activeSeat = finalOrder[0];
    this.boardScene.setCameraMode('overview');
    this.renderPlayerHud();
    this.broadcastRoomState();

    const first = this.players[finalOrder[0]];
    this.audio.playFanfare('rare');
    this.callbacks.onSendHaptic(first.seatIndex, 'win');

    const ordinals = ['1ST', '2ND', '3RD', '4TH'];
    this.showActionHtml(`
      <div class="rarity-pill legendary">TURN ORDER LOCKED!</div>
      <h2>${first.emoji} ${first.name} Goes First!</h2>
      <p>Roll again on Turn 1 to start moving across Bureaucrat Bay!</p>
      <div class="results-list">
        ${finalOrder
          .map((seat, rank) => {
            const pl = this.players[seat];
            const rec = finalRolls.get(seat);
            const rollLabel = rec
              ? rec.tieBreaker !== undefined
                ? `Rolled ${rec.initial} (TB: ${rec.tieBreaker})`
                : `Rolled ${rec.initial}`
              : 'Rolled -';
            return `
              <div class="result-row ${rank === 0 ? 'winner' : ''}">
                <span><strong>${ordinals[rank]}</strong> &nbsp; ${pl.emoji} ${pl.name}</span>
                <span>🎲 ${rollLabel}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `);

    await sleep(2600);
    this.hideActionModal();
  }

  private async triggerMunicipalVaultEvent(): Promise<void> {
    this.phase = 'municipal_event';
    this.vaultSpaceId =
      LEGENDARY_VAULT_PADS[Math.floor(Math.random() * LEGENDARY_VAULT_PADS.length)];
    this.boardScene.setVaultSpace(this.vaultSpaceId);
    this.boardScene.setCameraMode('overview');
    this.renderPlayerHud();

    await this.showStamp('LEGENDARY VAULT!', 1200);
    await this.showMayor(
      `MUNICIPAL EVENT! A Golden Vault holding a 3-POINT LEGENDARY PLUSHIE (${LEGENDARY_VAULT_COST}c) just opened on the island!`,
      2600
    );
  }

  private async runSingleTurn(seatIndex: number): Promise<void> {
    const p = this.players[seatIndex];
    this.phase = 'turn_start';
    this.boardScene.setCameraMode('follow', seatIndex);
    this.callbacks.onSendHaptic(seatIndex, 'turn');

    let diceCount = 1;

    if (p.mode === 'ai') {
      await sleep(450);
      const chosenItem = this.chooseAiItem(p);
      if (chosenItem) {
        this.renderPlayerHud();
        diceCount = await this.executeItem(p, chosenItem);
        this.renderPlayerHud();
      }
    } else {
      let readyToRoll = false;
      while (!readyToRoll) {
        const usableItems = getUsableItems(p.items, diceCount);
        const opts: PendingChoice['options'] = [
          { id: 'roll', label: '🎲 Roll Dice!', sub: diceCount === 2 ? 'Double-Stamp Active!' : 'Move 1–6 spaces' },
        ];
        if (usableItems.length > 0) {
          opts.push({
            id: 'items',
            label: `🎒 Use Item (${usableItems.length})`,
            sub: usableItems.map((id) => BOARD_ITEMS[id].emoji).join(' '),
          });
        }
        const pick = await this.promptChoice(
          seatIndex,
          `${p.name}’s Turn!`,
          `Coins: ${p.coins} • Plushie Score: ${getPlushieScore(p.plushies)} pts`,
          opts
        );
        if (pick === 'items') {
          this.phase = 'item_select';
          const itemPick = await this.promptChoice(
            seatIndex,
            'Choose a Bureaucratic Item',
            'Press B to go back',
            usableItems.map((id) => {
              const originalIdx = p.items.indexOf(id);
              return {
                id: `${originalIdx}:${id}`,
                label: `${BOARD_ITEMS[id].emoji} ${BOARD_ITEMS[id].name}`,
                sub: BOARD_ITEMS[id].shortDesc,
              };
            }),
            true
          );
          if (itemPick) {
            const [idxStr, itemId] = itemPick.split(':');
            p.items.splice(Number(idxStr), 1);
            diceCount = await this.executeItem(p, itemId as BoardItemId);
            this.renderPlayerHud();
          }
        } else {
          readyToRoll = true;
        }
      }
    }

    this.phase = 'dice_roll';
    this.boardScene.showDice(seatIndex, true, undefined, undefined, diceCount);

    if (p.mode === 'ai') {
      await sleep(600);
    } else {
      this.showActionHtml(`
        <h2>${p.emoji} ${p.name} — Jump &amp; Hit the Dice!</h2>
        <p>Press <strong>A / SPACE</strong> (or click) to jump and bonk!</p>
        <button id="btn-roll-now" class="btn-primary-big">🎲 JUMP &amp; ROLL!</button>
      `);
      await new Promise<void>((resolve) => {
        this.diceAwaitSeat = seatIndex;
        this.diceAwaitResolve = resolve;
        document.getElementById('btn-roll-now')?.addEventListener('click', () => {
          if (this.diceAwaitResolve) {
            const fn = this.diceAwaitResolve;
            this.diceAwaitResolve = null;
            this.diceAwaitSeat = -1;
            fn();
          }
        });
      });
      this.hideActionModal();
    }

    const roll1 = 1 + Math.floor(Math.random() * 6);
    const roll2 = diceCount === 2 ? 1 + Math.floor(Math.random() * 6) : 0;
    const totalSteps = roll1 + roll2;
    this.audio.playHop();
    await this.boardScene.playDiceHitAnimation(
      seatIndex,
      roll1,
      diceCount === 2 ? roll2 : undefined,
      () => this.audio.playDiceLand()
    );
    await this.showStamp(diceCount === 2 ? `${roll1} + ${roll2} = ${totalSteps}!` : `ROLLED ${totalSteps}!`, 720);
    this.boardScene.hideDice();

    this.phase = 'moving';
    let stepsLeft = totalSteps;
    while (stepsLeft > 0) {
      const currSpace = getSpace(p.spaceId);
      let nextId = currSpace.next[0];

      if (currSpace.next.length > 1) {
        this.phase = 'fork_choice';
        if (p.mode === 'ai') {
          nextId = this.chooseAiFork(p, currSpace.next);
          await sleep(280);
        } else {
          nextId = await this.promptFork(seatIndex, p.spaceId, currSpace.next);
        }
        this.phase = 'moving';
      }

      const prevId = p.spaceId;
      p.spaceId = nextId;
      p.stats.spacesWalked += 1;
      this.audio.playHop();
      await this.boardScene.animatePlayerHop(seatIndex, prevId, nextId, 0.3);
      this.boardScene.syncPlayers(this.players);
      stepsLeft -= 1;

      const landed = getSpace(nextId);
      if (landed.type === 'shop' && p.items.length < 3 && p.coins >= 8) {
        await this.handlePassingShop(p);
      }
      if (nextId === this.clawSpaceId) {
        await this.handlePassingClawBooth(p);
      }
      if (this.vaultSpaceId !== null && nextId === this.vaultSpaceId) {
        await this.handlePassingVault(p);
      }
    }

    await this.resolveLandedSpace(p);
    this.renderPlayerHud();
    this.broadcastRoomState();
  }

  private chooseAiItem(p: PlayerState): BoardItemId | null {
    if (p.items.length === 0) return null;
    if (p.items.includes('requisition_order')) {
      p.items.splice(p.items.indexOf('requisition_order'), 1);
      return 'requisition_order';
    }
    if (p.items.includes('claw_magnet') && !p.activeClawMagnet) {
      if (shortestBoardDistance(p.spaceId, this.clawSpaceId) <= 6) {
        p.items.splice(p.items.indexOf('claw_magnet'), 1);
        return 'claw_magnet';
      }
    }
    if (p.items.includes('double_dice') && Math.random() < 0.75) {
      p.items.splice(p.items.indexOf('double_dice'), 1);
      return 'double_dice';
    }
    if (p.items.includes('tax_audit') && Math.random() < 0.7) {
      p.items.splice(p.items.indexOf('tax_audit'), 1);
      return 'tax_audit';
    }
    if (p.items.includes('swap_whistle')) {
      const myDist = shortestBoardDistance(p.spaceId, this.clawSpaceId);
      const closer = this.players.some(
        (o) => o.seatIndex !== p.seatIndex && shortestBoardDistance(o.spaceId, this.clawSpaceId) + 3 < myDist
      );
      if (closer) {
        p.items.splice(p.items.indexOf('swap_whistle'), 1);
        return 'swap_whistle';
      }
    }
    return null;
  }

  private chooseAiFork(p: PlayerState, options: number[]): number {
    const target = this.vaultSpaceId !== null && p.coins >= LEGENDARY_VAULT_COST ? this.vaultSpaceId : this.clawSpaceId;
    if (p.personality === 'chaotic') {
      const shortcut = options.find((id) => getSpace(id).isShortcut);
      if (shortcut !== undefined && Math.random() < 0.7) return shortcut;
    }
    let best = options[0];
    let bestDist = Infinity;
    for (const id of options) {
      const d = shortestBoardDistance(id, target);
      if (d < bestDist) {
        bestDist = d;
        best = id;
      }
    }
    return best;
  }

  private async executeItem(p: PlayerState, itemId: BoardItemId): Promise<number> {
    p.stats.itemsUsed += 1;
    const item = BOARD_ITEMS[itemId];
    await this.showStamp(item.name.toUpperCase(), 900);

    if (itemId === 'double_dice') {
      await this.showMayor(`${p.name} flashed a Double-Stamp Permit! Two 3D dice coming up!`, 1500);
      return 2;
    }
    if (itemId === 'claw_magnet') {
      p.activeClawMagnet = true;
      this.renderPlayerHud();
      await this.showMayor(`${p.name} snapped on a Claw Magnet! Rare & Legendary plushie odds boosted!`, 1700);
      return 1;
    }
    if (itemId === 'tax_audit') {
      const rivals = this.players.filter((o) => o.seatIndex !== p.seatIndex);
      rivals.sort((a, b) => b.coins - a.coins);
      const victim = rivals[0];
      const stolen = Math.min(victim.coins, 6 + Math.floor(Math.random() * 5));
      victim.coins -= stolen;
      p.coins += stolen;
      p.stats.coinsAudited += stolen;
      this.renderPlayerHud();
      this.boardScene.spawnCoinBurst(victim.spaceId, 8, true);
      this.boardScene.spawnCoinBurst(p.spaceId, 8, false);
      this.audio.playCoin();
      this.callbacks.onSendHaptic(victim.seatIndex, 'bonk');
      await this.showMayor(`AUDITED! ${p.name} confiscated ${stolen} coins from ${victim.name}!`, 1900);
      return 1;
    }
    if (itemId === 'swap_whistle') {
      const rivals = this.players.filter((o) => o.seatIndex !== p.seatIndex);
      rivals.sort(
        (a, b) =>
          shortestBoardDistance(a.spaceId, this.clawSpaceId) -
          shortestBoardDistance(b.spaceId, this.clawSpaceId)
      );
      const target = rivals[0];
      const tmp = p.spaceId;
      p.spaceId = target.spaceId;
      target.spaceId = tmp;
      this.boardScene.syncPlayers(this.players);
      this.audio.playHop();
      await this.showMayor(`RE-ZONED! ${p.name} whistled and swapped places with ${target.name}!`, 1900);
      return 1;
    }
    if (itemId === 'requisition_order') {
      const rivalsWithPlush = this.players.filter(
        (o) => o.seatIndex !== p.seatIndex && o.plushies.length > 0
      );
      if (rivalsWithPlush.length === 0) {
        p.coins += 12;
        this.renderPlayerHud();
        await this.showMayor(`Nobody has a plushie to requisition! Town Hall refunds ${p.name} 12 coins!`, 1800);
      } else {
        rivalsWithPlush.sort((a, b) => getPlushieScore(b.plushies) - getPlushieScore(a.plushies));
        const victim = rivalsWithPlush[0];
        const idx = Math.floor(Math.random() * victim.plushies.length);
        const [taken] = victim.plushies.splice(idx, 1);
        p.plushies.push(taken);
        this.renderPlayerHud();
        this.audio.playFanfare(taken.rarity);
        this.callbacks.onSendHaptic(victim.seatIndex, 'bonk');
        await this.showMayor(
          `OFFICIAL HEIST! ${p.name} requisitioned ${taken.emoji} ${taken.name} (${taken.points}pt) from ${victim.name}!`,
          2400
        );
      }
      return 1;
    }
    return 1;
  }

  private promptShopChoice(p: PlayerState, stock: BoardItemId[]): Promise<number | null> {
    return new Promise((resolve) => {
      this.shopState = {
        seatIndex: p.seatIndex,
        stock,
        selectedIdx: 0,
        resolve,
      };
      this.boardScene.setShopSelectedIndex(0);

      const cardsHtml = stock
        .map((id, idx) => {
          const item = BOARD_ITEMS[id];
          const affordable = p.coins >= item.cost;
          return `
            <button
              type="button"
              class="shop-item-card ${idx === 0 ? 'selected' : ''} ${!affordable ? 'unaffordable' : ''}"
              data-shop-idx="${idx}"
              ${!affordable ? 'aria-disabled="true"' : ''}
            >
              <div class="shop-card-top">
                <span class="shop-item-emoji">${item.emoji}</span>
                <span class="shop-price-badge ${!affordable ? 'too-pricey' : ''}">🪙 ${item.cost}c</span>
              </div>
              <div class="shop-item-name">${item.name}</div>
              <div class="shop-item-desc">${item.shortDesc}</div>
              <div class="shop-card-cta">${affordable ? (idx === 0 ? 'A / Click to Buy' : 'Click to Inspect') : 'Need more coins'}</div>
            </button>
          `;
        })
        .join('');

      this.showActionHtml(
        `
          <div class="shop-counter-bar">
            <div class="shop-bar-header">
              <div class="shop-bar-title-group">
                <span class="shop-bar-title">${p.emoji} 🦉 Owl’s Permit Shop</span>
                <span class="shop-wallet-pill">🪙 ${p.coins} coins</span>
                <span class="shop-bag-pill">🎒 ${p.items.length}/3</span>
              </div>
              <div class="shop-bar-hint">◀ ▶ Inspect 3D Counter • A: Buy • B: Leave</div>
            </div>
            <div class="shop-cards-row">
              ${cardsHtml}
              <button type="button" class="shop-item-card shop-leave-card" data-shop-idx="${stock.length}">
                <div class="shop-leave-emoji">🚶</div>
                <div class="shop-item-name">Leave</div>
                <div class="shop-item-desc">Keep walking (B)</div>
              </button>
            </div>
          </div>
        `,
        { bottomDocked: true }
      );

      this.actionCardEl.querySelectorAll<HTMLButtonElement>('[data-shop-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ss = this.shopState;
          if (!ss) return;
          const idx = Number(btn.dataset.shopIdx);

          if (idx >= ss.stock.length) {
            this.boardScene.setShopSelectedIndex(idx);
            const finish = ss.resolve;
            this.shopState = null;
            this.hideActionModal();
            finish(null);
            return;
          }

          if (idx !== ss.selectedIdx) {
            ss.selectedIdx = idx;
            this.boardScene.setShopSelectedIndex(idx);
            this.audio.playDiceTick();
            this.updateShopCardSelection();
            return;
          }

          const item = BOARD_ITEMS[ss.stock[idx]];
          if (p.coins >= item.cost) {
            const finish = ss.resolve;
            this.shopState = null;
            this.hideActionModal();
            finish(idx);
          } else {
            this.audio.playNegative();
          }
        });
      });
    });
  }

  private updateShopCardSelection(): void {
    const ss = this.shopState;
    if (!ss) return;
    const p = this.players[ss.seatIndex];
    this.actionCardEl.querySelectorAll<HTMLButtonElement>('[data-shop-idx]').forEach((btn) => {
      const idx = Number(btn.dataset.shopIdx);
      const isSelected = idx === ss.selectedIdx;
      btn.classList.toggle('selected', isSelected);

      if (idx < ss.stock.length) {
        const item = BOARD_ITEMS[ss.stock[idx]];
        const affordable = p.coins >= item.cost;
        const ctaEl = btn.querySelector('.shop-card-cta');
        if (ctaEl) {
          ctaEl.textContent = affordable
            ? isSelected
              ? 'A / Click to Buy'
              : 'Click to Inspect'
            : 'Need more coins';
        }
      }
    });
  }

  private async handlePassingShop(p: PlayerState): Promise<void> {
    this.phase = 'passing_shop';
    const stock: BoardItemId[] = ['double_dice'];
    const pool = ITEM_SHOP_ORDER.filter((id) => id !== 'double_dice');
    while (stock.length < 3 && pool.length > 0) {
      const i = Math.floor(Math.random() * pool.length);
      stock.push(pool.splice(i, 1)[0]);
    }

    this.boardScene.openShopShowcase(p.spaceId, stock, 0);

    if (p.mode === 'ai') {
      await sleep(700);
      const affordable = stock
        .map((id, idx) => ({ id, idx }))
        .filter(({ id }) => p.coins >= BOARD_ITEMS[id].cost + 10);

      if (affordable.length > 0 && Math.random() < 0.6) {
        const pick = affordable[Math.floor(Math.random() * affordable.length)];
        this.boardScene.setShopSelectedIndex(pick.idx);
        this.audio.playDiceTick();
        await sleep(420);

        const item = BOARD_ITEMS[pick.id];
        p.coins -= item.cost;
        p.items.push(pick.id);
        this.audio.playCoin();
        this.renderPlayerHud();
        this.broadcastRoomState();

        await this.boardScene.playShopPurchaseAnimation(pick.idx);
        await this.showStamp('SOLD!', 800);
        await this.showMayor(`${p.name} picked up a ${item.name} at the Permit Shop!`, 1250);
      } else {
        this.boardScene.setShopSelectedIndex(stock.length);
        await sleep(400);
      }

      this.boardScene.closeShopShowcase();
      this.boardScene.setCameraMode('follow', p.seatIndex);
      return;
    }

    const chosenIdx = await this.promptShopChoice(p, stock);

    if (chosenIdx !== null) {
      const itemId = stock[chosenIdx];
      const item = BOARD_ITEMS[itemId];
      p.coins -= item.cost;
      p.items.push(itemId);
      this.audio.playCoin();
      this.renderPlayerHud();
      this.broadcastRoomState();

      await this.boardScene.playShopPurchaseAnimation(chosenIdx);
      await this.showStamp('SOLD!', 850);
    }

    this.boardScene.closeShopShowcase();
    this.boardScene.setCameraMode('follow', p.seatIndex);
  }

  private async handlePassingClawBooth(p: PlayerState): Promise<void> {
    this.phase = 'passing_claw';
    const cost = getClawCost(this.flashSaleActive, CLAW_BOOTH_COST, 10);
    this.boardScene.setCameraMode('claw', p.seatIndex);

    if (p.coins < cost) {
      await this.showMayor(
        `${p.name} passed the Plushie Claw Booth, but needs ${cost} coins (has ${p.coins})!`,
        1500
      );
      this.boardScene.setCameraMode('follow', p.seatIndex);
      return;
    }

    let wantsToBuy = true;
    if (p.mode !== 'ai') {
      const pick = await this.promptChoice(
        p.seatIndex,
        this.flashSaleActive ? '🧸 FLASH SALE CLAW BOOTH! (10c)' : '🧸 Municipal Plushie Claw Booth!',
        `Pay 🪙 ${cost} coins to pull a Plushie!${p.activeClawMagnet ? ' (🧲 Claw Magnet Active: High Rare/Legendary Odds!)' : ''}`,
        [
          { id: 'buy', label: `🕹️ Pull the Claw! (-${cost} coins)` },
          { id: 'skip', label: 'Save my coins for later' },
        ],
        true
      );
      wantsToBuy = pick === 'buy';
    }

    if (!wantsToBuy) {
      this.boardScene.setCameraMode('follow', p.seatIndex);
      return;
    }

    p.coins -= cost;
    const plushie = rollClawPlushie(p.activeClawMagnet);
    p.activeClawMagnet = false;
    p.plushies.push(plushie);
    this.renderPlayerHud();

    this.audio.playClawJingle();
    await this.boardScene.playClawGrabAnimation(plushie);
    await this.revealPlushieModal(p, plushie);

    this.clawSpaceId = pickNextClawPad(this.clawSpaceId);
    this.boardScene.setClawBoothSpace(this.clawSpaceId, false);
    this.boardScene.setCameraMode('follow', p.seatIndex);
    this.renderPlayerHud();
  }

  private async handlePassingVault(p: PlayerState): Promise<void> {
    this.phase = 'passing_vault';
    if (p.coins < LEGENDARY_VAULT_COST) {
      await this.showMayor(
        `${p.name} peered into the Golden Vault! Needs ${LEGENDARY_VAULT_COST} coins for the Legendary Plushie!`,
        1600
      );
      return;
    }

    let buy = true;
    if (p.mode !== 'ai') {
      const pick = await this.promptChoice(
        p.seatIndex,
        '👑 GOLDEN LEGENDARY VAULT!',
        `Pay 🪙 ${LEGENDARY_VAULT_COST} coins for a guaranteed 3-POINT LEGENDARY PLUSHIE!`,
        [
          { id: 'buy', label: `👑 Claim Legendary Plushie (-${LEGENDARY_VAULT_COST}c)` },
          { id: 'skip', label: 'Walk past' },
        ],
        true
      );
      buy = pick === 'buy';
    }

    if (!buy) return;

    p.coins -= LEGENDARY_VAULT_COST;
    const legendary = pickPlushieByRarity('legendary');
    p.plushies.push(legendary);
    this.vaultSpaceId = null;
    this.boardScene.setVaultSpace(null);
    this.renderPlayerHud();
    await this.revealPlushieModal(p, legendary);
  }

  private async revealPlushieModal(p: PlayerState, plushie: PlushieDefinition): Promise<void> {
    this.audio.playFanfare(plushie.rarity);
    this.callbacks.onSendHaptic(p.seatIndex, 'win');
    this.boardScene.spawnCoinBurst(p.spaceId, plushie.rarity === 'legendary' ? 20 : 12, false);
    this.boardScene.launchFireworkBurst(-6, 10.5, -14);
    this.boardScene.launchFireworkBurst(6, 11.5, -15);

    this.showActionHtml(`
      <div class="rarity-pill ${plushie.rarity}">${plushie.rarity} • +${plushie.points} PLUSHIE PT${plushie.points > 1 ? 'S' : ''}!</div>
      <div class="plushie-big-emoji">${plushie.emoji}</div>
      <h2>${p.name} got ${plushie.name}!</h2>
      <p>“${plushie.blurb}”</p>
    `);
    await sleep(2600);
    this.hideActionModal();
  }

  private async resolveLandedSpace(p: PlayerState): Promise<void> {
    this.phase = 'space_event';
    const space = getSpace(p.spaceId);

    if (space.type === 'blue' || space.type === 'start' || space.type === 'shop' || space.type === 'claw_pad') {
      const gain = space.type === 'start' ? 5 : 3;
      p.coins += gain;
      p.roundAlignment = 'blue';
      this.renderPlayerHud();
      this.audio.playCoin();
      this.boardScene.spawnCoinBurst(p.spaceId, 8, false);
      const quip = space.type === 'start'
        ? `Town Pier welcome bonus! +${gain} coins!`
        : MAYOR_BLUE_QUIPS[Math.floor(Math.random() * MAYOR_BLUE_QUIPS.length)];
      await this.showMayor(`${p.name}: ${quip}`, 1450);
    } else if (space.type === 'red') {
      const loss = Math.min(p.coins, 3);
      p.coins -= loss;
      p.roundAlignment = 'red';
      p.stats.redSpaces += 1;
      this.renderPlayerHud();
      this.audio.playNegative();
      this.callbacks.onSendHaptic(p.seatIndex, 'bonk');
      this.boardScene.spawnCoinBurst(p.spaceId, 6, true);
      const quip = MAYOR_RED_QUIPS[Math.floor(Math.random() * MAYOR_RED_QUIPS.length)];
      await this.showMayor(`${p.name}: ${quip}`, 1550);
    } else if (space.type === 'event') {
      p.roundAlignment = Math.random() < 0.5 ? 'blue' : 'red';
      p.stats.decreesTriggered += 1;
      this.renderPlayerHud();
      await this.triggerDecreeCard(p);
    }
  }

  private async triggerDecreeCard(p: PlayerState): Promise<void> {
    const card = DECREE_DECK[Math.floor(Math.random() * DECREE_DECK.length)];
    await this.showStamp(card.stampText, 950);
    await this.showMayor(`${card.title} — ${card.mayorLine}`, 2100);

    switch (card.id) {
      case 'flash_sale': {
        this.flashSaleActive = true;
        this.boardScene.setClawBoothSpace(this.clawSpaceId, true);
        this.renderPlayerHud();
        break;
      }
      case 'tax_audit': {
        const sorted = [...this.players].sort((a, b) => b.coins - a.coins);
        const richest = sorted[0];
        const poorest = sorted[sorted.length - 1];
        if (richest.seatIndex !== poorest.seatIndex) {
          const transfer = Math.min(richest.coins, 6);
          richest.coins -= transfer;
          poorest.coins += transfer;
          this.renderPlayerHud();
          this.boardScene.spawnCoinBurst(poorest.spaceId, 8, false);
          this.audio.playCoin();
          await this.showMayor(`${richest.name} paid ${transfer}c to ${poorest.name}!`, 1500);
        }
        break;
      }
      case 'desk_shuffle': {
        const others = this.players.filter((o) => o.seatIndex !== p.seatIndex);
        const partner = others[Math.floor(Math.random() * others.length)];
        const tmp = p.spaceId;
        p.spaceId = partner.spaceId;
        partner.spaceId = tmp;
        this.boardScene.syncPlayers(this.players);
        this.audio.playHop();
        await this.showMayor(`${p.name} and ${partner.name} swapped tiles!`, 1500);
        break;
      }
      case 'lost_found_plushie': {
        const rare = pickPlushieByRarity('rare');
        p.plushies.push(rare);
        this.renderPlayerHud();
        await this.revealPlushieModal(p, rare);
        break;
      }
      case 'speed_permit': {
        p.coins += 8;
        this.renderPlayerHud();
        this.audio.playCoin();
        this.boardScene.spawnCoinBurst(p.spaceId, 10, false);
        break;
      }
      case 'turnip_dividend': {
        for (const pl of this.players) {
          pl.coins += pl.seatIndex === p.seatIndex ? 7 : 4;
        }
        this.renderPlayerHud();
        this.audio.playCoin();
        this.boardScene.spawnCoinBurst(p.spaceId, 10, false);
        break;
      }
      case 'cutie_fine': {
        p.coins = Math.max(0, p.coins - 4);
        this.renderPlayerHud();
        this.audio.playNegative();
        this.boardScene.spawnCoinBurst(p.spaceId, 5, true);
        break;
      }
    }
  }

  public async runPracticeMiniGame(mgId: MiniGameId): Promise<void> {
    this.practiceMode = true;
    const meta = MINIGAME_META[mgId];
    const teams: MiniGameTeams =
      meta.category === '2v2'
        ? { category: '2v2', groups: [[0, 1], [2, 3]] }
        : meta.category === '1v3'
          ? { category: '1v3', groups: [[0], [1, 2, 3]] }
          : { category: 'ffa', groups: [[0], [1], [2], [3]] };

    this.lobbyOverlay.classList.add('hidden');
    await this.runMiniGameSequence(mgId, teams);

    this.phase = 'lobby';
    this.practiceMode = false;
    this.lobbyOverlay.classList.remove('hidden');
    this.boardScene.setCameraMode('overview');
    this.audio.stopMusic();
    this.broadcastRoomState();
  }

  private async runMiniGameSequence(mgId: MiniGameId, teams: MiniGameTeams): Promise<void> {
    const meta = MINIGAME_META[mgId];
    this.phase = 'minigame_intro';
    this.matchHudEl.classList.add('hidden');
    this.forkHintEl.classList.add('hidden');
    this.broadcastRoomState();

    // Create the 3D mini-game arena immediately so it renders live behind the controls briefing
    this.activeMiniGame = createMiniGame(mgId, {
      players: this.players,
      teams,
      audio: this.audio,
      onHaptic: (seat, pat) => this.callbacks.onSendHaptic(seat, pat),
    });
    this.activeMiniGame.resize(window.innerWidth, window.innerHeight);

    const teamDesc =
      teams.category === '2v2'
        ? `🔵 ${teams.groups[0].map((s) => this.players[s].name).join(' & ')}  VS  🔴 ${teams.groups[1].map((s) => this.players[s].name).join(' & ')}`
        : teams.category === '1v3'
          ? `🎯 SOLO: ${this.players[teams.groups[0][0]].name}  VS  🏃 TRIO: ${teams.groups[1].map((s) => this.players[s].name).join(', ')}`
          : '🌟 EVERYONE FOR THEMSELVES!';

    const renderControlRows = (items: typeof meta.controls): string =>
      items
        .map(
          (c) => `
        <div class="mg-ctrl-row">
          <span class="mg-ctrl-key">${c.key}</span>
          <div class="mg-ctrl-text">
            <strong>${c.action}</strong>
            <span>${c.detail}</span>
          </div>
        </div>
      `
        )
        .join('');

    const controlsHtml = meta.roleControls
      ? `
        <div class="mg-ctrl-roles">
          <div class="mg-ctrl-role-col">
            <div class="mg-ctrl-role-title">${meta.roleControls.soloLabel}</div>
            ${renderControlRows(meta.roleControls.solo)}
          </div>
          <div class="mg-ctrl-role-col">
            <div class="mg-ctrl-role-title">${meta.roleControls.trioLabel}</div>
            ${renderControlRows(meta.roleControls.trio)}
          </div>
        </div>
      `
      : `<div class="mg-ctrl-list">${renderControlRows(meta.controls)}</div>`;

    const hasHuman = this.players.some((p) => p.mode !== 'ai');

    this.showActionHtml(`
      <div class="rarity-pill rare">${meta.category.toUpperCase()} MINI-GAME • CONTROLS</div>
      <h2>${meta.title}</h2>
      <p style="margin-bottom:8px">${meta.tagline}</p>
      <div style="font-weight:900;font-size:16px;margin-bottom:12px;color:#8b5a2b">${teamDesc}</div>
      <div class="mg-ctrl-box">
        ${controlsHtml}
      </div>
      <button id="btn-mg-ready" class="btn-primary-big" style="margin-top:14px">
        🚀 START MINI-GAME! <span class="key-badge">SPACE / A</span>
      </button>
    `);

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.mgReadyResolve = null;
        this.audio.playDiceTick();
        resolve();
      };
      this.mgReadyResolve = finish;
      document.getElementById('btn-mg-ready')?.addEventListener('click', finish);
      if (!hasHuman) {
        setTimeout(finish, 3600);
      }
    });

    // Crisp 3-2-1-GO countdown before action begins
    this.showActionHtml(`
      <div class="rarity-pill rare">${meta.title.toUpperCase()}</div>
      <div id="mg-countdown" style="font-size:64px;font-weight:950;color:#d62828;margin:8px 0">3</div>
    `);

    const cdEl = document.getElementById('mg-countdown')!;
    for (const label of ['3', '2', '1', 'GO!']) {
      cdEl.textContent = label;
      this.audio.playCountdown(label === 'GO!');
      await sleep(label === 'GO!' ? 450 : 700);
    }

    this.hideActionModal();
    this.mgTitlePillEl.textContent = meta.title.toUpperCase();
    this.mgCatPillEl.textContent = meta.category.toUpperCase();
    this.mgHudEl.classList.remove('hidden');
    this.phase = 'minigame_play';
    this.audio.startMusic('minigame');

    await new Promise<void>((resolve) => {
      const check = () => {
        if (!this.activeMiniGame || this.activeMiniGame.isFinished()) {
          resolve();
        } else {
          requestAnimationFrame(check);
        }
      };
      requestAnimationFrame(check);
    });

    const result: MiniGameResult = this.activeMiniGame.getResult();
    this.mgHudEl.classList.add('hidden');
    this.phase = 'minigame_results';

    if (!this.practiceMode) {
      result.coinRewards.forEach((coins, seat) => {
        this.players[seat].coins += coins;
      });
      for (const w of result.winners) {
        this.players[w].stats.minigamesWon += 1;
        this.callbacks.onSendHaptic(w, 'win');
      }
    }

    this.audio.playFanfare('rare');
    this.showActionHtml(`
      <div class="rarity-pill legendary">MINI-GAME RESULTS</div>
      <h2>${result.headline}</h2>
      <div class="results-list">
        ${result.placements
          .map((seat, rank) => {
            const pl = this.players[seat];
            const isWin = result.winners.includes(seat);
            return `
              <div class="result-row ${isWin ? 'winner' : ''}">
                <span>#${rank + 1} ${pl.emoji} ${pl.name}</span>
                <span style="color:#c78800">+🪙 ${result.coinRewards[seat]} coin${result.coinRewards[seat] === 1 ? '' : 's'}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `);

    await sleep(3200);
    this.hideActionModal();

    this.activeMiniGame.dispose();
    this.activeMiniGame = null;

    if (!this.practiceMode) {
      this.matchHudEl.classList.remove('hidden');
      this.audio.startMusic('board');
      this.renderPlayerHud();
    }
  }

  private renderMiniGameHud(snap: MiniGameHudSnapshot): void {
    this.mgTimerPillEl.textContent = `${Math.max(0, Math.ceil(snap.timeLeft))}`;
    if (snap.banner) {
      this.mgBannerEl.textContent = snap.banner;
      this.mgBannerEl.classList.remove('hidden');
    } else {
      this.mgBannerEl.classList.add('hidden');
    }

    for (let i = 0; i < 4; i++) {
      const chip = document.getElementById(`mg-score-${i}`);
      if (!chip) continue;
      const p = this.players[i];
      chip.style.borderColor = p.color;
      chip.textContent = `${p.emoji} ${p.name}: ${snap.seatScores[i]}`;
    }
  }

  private async runAwardsAndPodium(): Promise<void> {
    this.phase = 'awards';
    this.boardScene.setCameraMode('overview');
    this.audio.startMusic('podium');

    await this.showStamp('HAPPY NEW YEAR!', 1300);
    await this.showMayor(
      '3... 2... 1... MIDNIGHT! Before we crown the 2027 Plushie Champion, time for TWO New Year’s Comedy Awards (+1 pt each)!',
      2500
    );

    const awards = calculateComedyAwards(this.players);
    for (const award of awards) {
      const bonusPlushie: PlushieDefinition = {
        id: `award_${award.id}`,
        name: award.title,
        rarity: 'common',
        points: 1,
        color: '#ffd700',
        accent: '#fff',
        emoji: '🏆',
        blurb: award.description,
      };
      for (const seat of award.winnerSeats) {
        this.players[seat].plushies.push(bonusPlushie);
      }
      this.renderPlayerHud();
      this.audio.playFanfare('rare');
      const names = award.winnerSeats.map((s) => `${this.players[s].emoji} ${this.players[s].name}`).join(' & ');
      this.showActionHtml(`
        <div class="rarity-pill legendary">COMEDY BONUS AWARD (+1 PLUSHIE PT!)</div>
        <div class="plushie-big-emoji">🏆</div>
        <h2>${award.title}</h2>
        <p>${award.description}</p>
        <div style="font-size:24px;font-weight:950;color:#2e7d32">Winner: ${names}!</div>
      `);
      await sleep(2800);
      this.hideActionModal();
    }

    this.phase = 'podium';
    const ranked = rankPlayers(this.players);
    this.boardScene.setupPodium(ranked.map((p) => p.seatIndex));
    this.boardScene.setCameraMode('podium');
    this.audio.playFanfare('legendary');
    this.callbacks.onSendHaptic(ranked[0].seatIndex, 'win');

    this.showActionHtml(`
      <div class="rarity-pill legendary">👑 GRAND PLUSHIE CHAMPION 👑</div>
      <div class="plushie-big-emoji">${ranked[0].emoji}</div>
      <h2>${ranked[0].name} Wins Bureaucrat Bay!</h2>
      <div class="results-list">
        ${ranked
          .map(
            (pl, idx) => `
          <div class="result-row ${idx === 0 ? 'winner' : ''}">
            <span>#${idx + 1} ${pl.emoji} ${pl.name}</span>
            <span>🧸 ${getPlushieScore(pl.plushies)} pts &nbsp;•&nbsp; 🪙 ${pl.coins}</span>
          </div>
        `
          )
          .join('')}
      </div>
      <div class="choice-row">
        <button id="btn-play-again" class="btn-primary-big">🎲 Play Again!</button>
        <button id="btn-to-lobby" class="btn-secondary">🏠 Lobby</button>
      </div>
    `);

    document.getElementById('btn-play-again')?.addEventListener('click', () => {
      this.hideActionModal();
      void this.startMatch();
    });

    document.getElementById('btn-to-lobby')?.addEventListener('click', () => {
      this.hideActionModal();
      this.matchHudEl.classList.add('hidden');
      this.boardScene.clearPodium();
      this.boardScene.setCameraMode('overview');
      this.phase = 'lobby';
      this.audio.stopMusic();
      this.lobbyOverlay.classList.remove('hidden');
      this.renderLobbySeats();
      this.broadcastRoomState();
    });
  }
}
