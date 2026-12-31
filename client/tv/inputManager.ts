import { EMPTY_INPUT, type ControllerState, type SeatControlMode } from '@shared/protocol';

type EdgeKey = 'a' | 'b' | 'x' | 'y' | 'up' | 'down' | 'left' | 'right';

function cloneInput(src: Readonly<ControllerState>): ControllerState {
  return { dx: src.dx, dy: src.dy, a: src.a, b: src.b, x: src.x, y: src.y };
}

export class InputManager {
  private seatModes: SeatControlMode[] = ['keyboard', 'ai', 'ai', 'ai'];
  private phoneInputs: ControllerState[] = [0, 1, 2, 3].map(() => cloneInput(EMPTY_INPUT));
  private current: ControllerState[] = [0, 1, 2, 3].map(() => cloneInput(EMPTY_INPUT));
  private previous: ControllerState[] = [0, 1, 2, 3].map(() => cloneInput(EMPTY_INPUT));
  private gamepadToSeat = new Map<number, number>();
  private prevGamepadA = new Map<number, boolean>();
  private keys = new Set<string>();
  private latchedKeys = new Set<string>();

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
      this.latchedKeys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.latchedKeys.clear();
    });
  }

  public setSeatModes(modes: SeatControlMode[]): void {
    this.seatModes = [...modes];
  }

  public setPhoneInput(seatIndex: number, state: ControllerState): void {
    if (seatIndex < 0 || seatIndex > 3) return;
    this.phoneInputs[seatIndex] = cloneInput(state);
  }

  public clearPhoneSeat(seatIndex: number): void {
    if (seatIndex < 0 || seatIndex > 3) return;
    this.phoneInputs[seatIndex] = cloneInput(EMPTY_INPUT);
  }

  public assignGamepadToSeat(gamepadIndex: number, seatIndex: number): void {
    for (const [gpIdx, sIdx] of this.gamepadToSeat.entries()) {
      if (sIdx === seatIndex) this.gamepadToSeat.delete(gpIdx);
    }
    this.gamepadToSeat.set(gamepadIndex, seatIndex);
  }

  public getConnectedGamepadCount(): number {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let count = 0;
    for (const p of pads) {
      if (p && p.connected) count++;
    }
    return count;
  }

  private readKeyboard(): ControllerState {
    const has = (code: string) => this.keys.has(code) || this.latchedKeys.has(code);
    let dx = 0;
    let dy = 0;
    if (has('ArrowLeft') || has('KeyA')) dx -= 1;
    if (has('ArrowRight') || has('KeyD')) dx += 1;
    if (has('ArrowUp') || has('KeyW')) dy -= 1;
    if (has('ArrowDown') || has('KeyS')) dy += 1;

    return {
      dx,
      dy,
      a: has('Space') || has('Enter'),
      b: has('ShiftLeft') || has('ShiftRight') || has('Escape') || has('Backspace'),
      x: has('KeyE'),
      y: has('KeyQ'),
    };
  }

  private readGamepad(gp: Gamepad): ControllerState {
    const dead = 0.28;
    let dx = Math.abs(gp.axes[0] ?? 0) > dead ? gp.axes[0] : 0;
    let dy = Math.abs(gp.axes[1] ?? 0) > dead ? gp.axes[1] : 0;
    if (gp.buttons[14]?.pressed) dx = -1;
    if (gp.buttons[15]?.pressed) dx = 1;
    if (gp.buttons[12]?.pressed) dy = -1;
    if (gp.buttons[13]?.pressed) dy = 1;

    return {
      dx,
      dy,
      a: Boolean(gp.buttons[0]?.pressed),
      b: Boolean(gp.buttons[1]?.pressed),
      x: Boolean(gp.buttons[2]?.pressed),
      y: Boolean(gp.buttons[3]?.pressed),
    };
  }

  public poll(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const kb = this.readKeyboard();
    this.latchedKeys.clear();

    for (let seat = 0; seat < 4; seat++) {
      this.previous[seat] = cloneInput(this.current[seat]);
      const mode = this.seatModes[seat];

      if (mode === 'phone') {
        this.current[seat] = cloneInput(this.phoneInputs[seat]);
      } else if (mode === 'keyboard') {
        this.current[seat] = cloneInput(kb);
      } else if (mode === 'gamepad') {
        let gpState: ControllerState = cloneInput(EMPTY_INPUT);
        for (const [gpIdx, mappedSeat] of this.gamepadToSeat.entries()) {
          if (mappedSeat === seat) {
            const gp = pads[gpIdx];
            if (gp && gp.connected) gpState = this.readGamepad(gp);
            break;
          }
        }
        this.current[seat] = gpState;
      } else {
        this.current[seat] = cloneInput(EMPTY_INPUT);
      }
    }
  }

  public pollUnassignedGamepadPress(): number | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const aNow = Boolean(gp.buttons[0]?.pressed || gp.buttons[9]?.pressed);
      const aPrev = this.prevGamepadA.get(i) ?? false;
      this.prevGamepadA.set(i, aNow);
      if (aNow && !aPrev && !this.gamepadToSeat.has(i)) {
        return i;
      }
    }
    return null;
  }

  public getInput(seatIndex: number): ControllerState {
    return this.current[seatIndex] ?? cloneInput(EMPTY_INPUT);
  }

  private keyActive(state: ControllerState, key: EdgeKey): boolean {
    switch (key) {
      case 'a': return state.a;
      case 'b': return state.b;
      case 'x': return state.x;
      case 'y': return state.y;
      case 'up': return state.dy < -0.5;
      case 'down': return state.dy > 0.5;
      case 'left': return state.dx < -0.5;
      case 'right': return state.dx > 0.5;
    }
  }

  public justPressed(seatIndex: number, key: EdgeKey): boolean {
    if (seatIndex < 0 || seatIndex > 3) return false;
    return this.keyActive(this.current[seatIndex], key) && !this.keyActive(this.previous[seatIndex], key);
  }

  public anyJustPressed(key: 'a' | 'b' | 'x' | 'y'): boolean {
    for (let i = 0; i < 4; i++) {
      if (this.justPressed(i, key)) return true;
    }
    return false;
  }
}
