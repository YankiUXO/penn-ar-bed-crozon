import { useSyncExternalStore } from 'react';

export type InputDevice = 'keyboard' | 'gamepad';
export type KeyboardLayout = 'azerty' | 'qwerty';

export type GamepadButtonName =
  | 'A'
  | 'B'
  | 'X'
  | 'Y'
  | 'LB'
  | 'RB'
  | 'LT'
  | 'RT'
  | 'SELECT'
  | 'START'
  | 'L3'
  | 'R3'
  | 'DPAD_UP'
  | 'DPAD_DOWN'
  | 'DPAD_LEFT'
  | 'DPAD_RIGHT';

export type InputAction =
  | 'move'
  | 'move_forward'
  | 'move_backward'
  | 'move_left'
  | 'move_right'
  | 'camera'
  | 'sprint'
  | 'interact'
  | 'confirm'
  | 'cancel'
  | 'skip'
  | 'dodge'
  | 'parry'
  | 'qte'
  | 'spell'
  | 'lantern'
  | 'cidre'
  | 'row'
  | 'bail'
  | 'map'
  | 'logbook'
  | 'settings'
  | 'battle_attack'
  | 'battle_skill'
  | 'battle_guard'
  | 'battle_lantern'
  | 'battle_consumables'
  | 'target_prev'
  | 'target_next'
  | 'skill_1'
  | 'skill_2'
  | 'skill_3'
  | 'dpad_nav';

export interface MovementVectorOut {
  x: number;
  z: number;
}

export interface GamepadFrameSnapshot {
  connected: boolean;
  gamepadId: string;
  /** Left stick horizontal: -1 (left) .. +1 (right) after radial deadzone */
  moveX: number;
  /** Left stick vertical: +1 (forward / stick up) .. -1 (backward / stick down) */
  moveY: number;
  /** Right stick horizontal: -1 (left) .. +1 (right) after radial deadzone */
  lookX: number;
  /** Right stick vertical: +1 (stick down) .. -1 (stick up) after radial deadzone */
  lookY: number;
  /** Analog trigger values 0..1 */
  ltValue: number;
  rtValue: number;
  buttons: Record<GamepadButtonName, boolean>;
  justPressed: Record<GamepadButtonName, boolean>;
  justReleased: Record<GamepadButtonName, boolean>;
}

export type GamepadButtonListener = (
  button: GamepadButtonName,
  snapshot: Readonly<GamepadFrameSnapshot>
) => void;

export interface InputPromptsSnapshot {
  device: InputDevice;
  layout: KeyboardLayout;
  isGamepad: boolean;
  gamepadConnected: boolean;
  glyph: (action: InputAction) => string;
}

const KEYBOARD_LAYOUT_STORAGE_KEY = 'pab_v14_keyboard_layout';
const STICK_DEADZONE = 0.18;
const TRIGGER_PRESS_THRESHOLD = 0.45;
const SAME_FRAME_GUARD_MS = 4.0;

// Standard W3C Gamepad API button index map
const GAMEPAD_BUTTON_MAP: ReadonlyArray<readonly [number, GamepadButtonName]> = [
  [0, 'A'],
  [1, 'B'],
  [2, 'X'],
  [3, 'Y'],
  [4, 'LB'],
  [5, 'RB'],
  [6, 'LT'],
  [7, 'RT'],
  [8, 'SELECT'],
  [9, 'START'],
  [10, 'L3'],
  [11, 'R3'],
  [12, 'DPAD_UP'],
  [13, 'DPAD_DOWN'],
  [14, 'DPAD_LEFT'],
  [15, 'DPAD_RIGHT'],
];

const ALL_BUTTON_NAMES: readonly GamepadButtonName[] = GAMEPAD_BUTTON_MAP.map(([, name]) => name);

function createButtonRecord(): Record<GamepadButtonName, boolean> {
  return {
    A: false,
    B: false,
    X: false,
    Y: false,
    LB: false,
    RB: false,
    LT: false,
    RT: false,
    SELECT: false,
    START: false,
    L3: false,
    R3: false,
    DPAD_UP: false,
    DPAD_DOWN: false,
    DPAD_LEFT: false,
    DPAD_RIGHT: false,
  };
}

function loadInitialKeyboardLayout(): KeyboardLayout {
  if (typeof window === 'undefined') return 'azerty';
  try {
    const raw = window.localStorage.getItem(KEYBOARD_LAYOUT_STORAGE_KEY);
    if (raw === 'qwerty' || raw === 'azerty') return raw;
  } catch {
    // Storage unavailable
  }
  return 'azerty';
}

// Module-level mutable state (zero per-frame GC allocations)
let activeInputDevice: InputDevice = 'keyboard';
let currentKeyboardLayout: KeyboardLayout = loadInitialKeyboardLayout();
let gamepadConnectedFlag = false;
let lastPollTimestampMs = -1000;
let listenersInitialized = false;
let lastMouseX = 0;
let lastMouseY = 0;
let mousePosInitialized = false;

const promptSubscribers = new Set<() => void>();
const buttonListeners = new Set<GamepadButtonListener>();

const gamepadSnapshot: GamepadFrameSnapshot = {
  connected: false,
  gamepadId: '',
  moveX: 0,
  moveY: 0,
  lookX: 0,
  lookY: 0,
  ltValue: 0,
  rtValue: 0,
  buttons: createButtonRecord(),
  justPressed: createButtonRecord(),
  justReleased: createButtonRecord(),
};

const prevButtonState: Record<GamepadButtonName, boolean> = createButtonRecord();
const stickScratch = { x: 0, y: 0 };
const defaultMoveOut: MovementVectorOut = { x: 0, z: 0 };

// Cached snapshot object for React useSyncExternalStore referential stability
let cachedPromptSnapshot: InputPromptsSnapshot = buildPromptSnapshot(
  activeInputDevice,
  currentKeyboardLayout,
  gamepadConnectedFlag
);

function buildPromptSnapshot(
  device: InputDevice,
  layout: KeyboardLayout,
  gamepadConnected: boolean
): InputPromptsSnapshot {
  return {
    device,
    layout,
    isGamepad: device === 'gamepad',
    gamepadConnected,
    glyph: (action: InputAction) => getActionGlyph(action, device, layout),
  };
}

function notifyPromptSubscribers(): void {
  cachedPromptSnapshot = buildPromptSnapshot(
    activeInputDevice,
    currentKeyboardLayout,
    gamepadConnectedFlag
  );
  promptSubscribers.forEach((cb) => cb());
}

export function getActiveInputDevice(): InputDevice {
  return activeInputDevice;
}

export function setActiveInputDevice(device: InputDevice): void {
  if (activeInputDevice === device) return;
  activeInputDevice = device;
  notifyPromptSubscribers();
}

export function getKeyboardLayout(): KeyboardLayout {
  return currentKeyboardLayout;
}

export function setKeyboardLayout(layout: KeyboardLayout): void {
  if (currentKeyboardLayout === layout) return;
  currentKeyboardLayout = layout;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(KEYBOARD_LAYOUT_STORAGE_KEY, layout);
    } catch {
      // Ignore storage errors
    }
  }
  notifyPromptSubscribers();
}

/**
 * Returns the compact display glyph for an input action based on active device & keyboard layout.
 */
export function getActionGlyph(
  action: InputAction,
  device: InputDevice = activeInputDevice,
  layout: KeyboardLayout = currentKeyboardLayout
): string {
  if (device === 'gamepad') {
    switch (action) {
      case 'move':
        return 'Stick G';
      case 'move_forward':
        return 'Stick G ↑';
      case 'move_backward':
        return 'Stick G ↓';
      case 'move_left':
        return 'Stick G ←';
      case 'move_right':
        return 'Stick G →';
      case 'camera':
        return 'Stick D';
      case 'sprint':
        return 'LT / L3';
      case 'interact':
        return 'A';
      case 'confirm':
        return 'A';
      case 'cancel':
        return 'B';
      case 'skip':
        return 'A';
      case 'dodge':
        return 'B';
      case 'parry':
        return 'RB';
      case 'qte':
        return 'A';
      case 'spell':
        return 'X';
      case 'lantern':
        return 'LB';
      case 'cidre':
        return 'Y';
      case 'row':
        return 'RT / A';
      case 'bail':
        return 'X';
      case 'map':
        return 'View';
      case 'logbook':
        return 'Croix ↑';
      case 'settings':
        return 'Menu';
      case 'battle_attack':
        return 'A';
      case 'battle_skill':
        return 'X';
      case 'battle_guard':
        return 'B';
      case 'battle_lantern':
        return 'LB';
      case 'battle_consumables':
        return 'Y';
      case 'target_prev':
        return 'Croix ←';
      case 'target_next':
        return 'Croix →';
      case 'skill_1':
        return 'X';
      case 'skill_2':
        return 'Y';
      case 'skill_3':
        return 'RB';
      case 'dpad_nav':
        return 'Croix';
    }
  }

  const isAzerty = layout === 'azerty';
  switch (action) {
    case 'move':
      return isAzerty ? 'ZQSD' : 'WASD';
    case 'move_forward':
      return isAzerty ? 'Z' : 'W';
    case 'move_backward':
      return 'S';
    case 'move_left':
      return isAzerty ? 'Q' : 'A';
    case 'move_right':
      return 'D';
    case 'camera':
      return 'Souris / Flèches';
    case 'sprint':
      return 'Maj';
    case 'interact':
      return 'E';
    case 'confirm':
      return 'Entrée';
    case 'cancel':
      return 'Échap';
    case 'skip':
      return 'Espace';
    case 'dodge':
      return 'Espace';
    case 'parry':
      return 'E / Clic D';
    case 'qte':
      return 'Espace';
    case 'spell':
      return 'R';
    case 'lantern':
      return 'F';
    case 'cidre':
      return 'C';
    case 'row':
      return 'Espace';
    case 'bail':
      return 'B';
    case 'map':
      return 'M';
    case 'logbook':
      return 'Tab';
    case 'settings':
      return 'Échap';
    case 'battle_attack':
      return '1';
    case 'battle_skill':
      return '2';
    case 'battle_guard':
      return '3';
    case 'battle_lantern':
      return '4';
    case 'battle_consumables':
      return '5';
    case 'target_prev':
      return isAzerty ? 'Q / ←' : 'A / ←';
    case 'target_next':
      return 'D / →';
    case 'skill_1':
      return isAzerty ? '1 / A' : '1 / Q';
    case 'skill_2':
      return '2 / E';
    case 'skill_3':
      return isAzerty ? '3 / Z' : '3 / W';
    case 'dpad_nav':
      return '1–5 / Flèches';
  }
}

/**
 * Computes normalized or raw 2D movement axes from currently pressed key codes & lowercased keys,
 * cleanly supporting both French AZERTY (ZQSD) and QWERTY (WASD) layouts on any physical hardware.
 * Pass `out` for zero allocations inside `useFrame`.
 */
export function getMovementVectorFromKeys(
  pressedCodes: ReadonlySet<string>,
  pressedKeys: ReadonlySet<string>,
  layout: KeyboardLayout = currentKeyboardLayout,
  out: MovementVectorOut = defaultMoveOut,
  includeArrows = false
): MovementVectorOut {
  const isAzerty = layout === 'azerty';
  let inX = 0;
  let inZ = 0;

  const fwd = isAzerty
    ? pressedKeys.has('z') || pressedCodes.has('KeyW')
    : pressedKeys.has('w') || pressedCodes.has('KeyW');
  const back = pressedKeys.has('s') || pressedCodes.has('KeyS');
  const left = isAzerty
    ? pressedKeys.has('q') || pressedCodes.has('KeyA')
    : pressedKeys.has('a') || pressedCodes.has('KeyA');
  const right = pressedKeys.has('d') || pressedCodes.has('KeyD');

  if (fwd || (includeArrows && pressedCodes.has('ArrowUp'))) inZ += 1;
  if (back || (includeArrows && pressedCodes.has('ArrowDown'))) inZ -= 1;
  if (right || (includeArrows && pressedCodes.has('ArrowRight'))) inX += 1;
  if (left || (includeArrows && pressedCodes.has('ArrowLeft'))) inX -= 1;

  out.x = inX;
  out.z = inZ;
  return out;
}

/**
 * Ergonomic AZERTY / QWERTY keyboard event matcher for discrete actions.
 */
export function matchesActionKey(
  e: KeyboardEvent,
  action: InputAction,
  layout: KeyboardLayout = currentKeyboardLayout
): boolean {
  const code = e.code;
  const key = e.key ? e.key.toLowerCase() : '';
  const isAzerty = layout === 'azerty';

  switch (action) {
    case 'move_forward':
      return isAzerty ? key === 'z' || code === 'KeyW' : key === 'w' || code === 'KeyW';
    case 'move_backward':
      return key === 's' || code === 'KeyS';
    case 'move_left':
      return isAzerty ? key === 'q' || code === 'KeyA' : key === 'a' || code === 'KeyA';
    case 'move_right':
      return key === 'd' || code === 'KeyD';
    case 'sprint':
      return code === 'ShiftLeft' || code === 'ShiftRight';
    case 'interact':
      return code === 'KeyE' || key === 'e';
    case 'confirm':
      return code === 'Enter' || code === 'Space';
    case 'cancel':
      return code === 'Escape' || code === 'Backspace';
    case 'skip':
      return code === 'Space' || code === 'Enter';
    case 'dodge':
      return code === 'Space';
    case 'parry':
      return code === 'KeyE' || key === 'e';
    case 'qte':
      return code === 'Space';
    case 'spell':
      return code === 'KeyR' || key === 'r';
    case 'lantern':
      return code === 'KeyF' || key === 'f';
    case 'cidre':
      return code === 'KeyC' || key === 'c';
    case 'row':
      return code === 'Space';
    case 'bail':
      return code === 'KeyB' || key === 'b';
    case 'map':
      return code === 'KeyM' || key === 'm';
    case 'logbook':
      return code === 'Tab';
    case 'settings':
      return code === 'Escape';
    case 'battle_attack':
      return code === 'Digit1';
    case 'battle_skill':
      return code === 'Digit2';
    case 'battle_guard':
      return code === 'Digit3';
    case 'battle_lantern':
      return code === 'Digit4';
    case 'battle_consumables':
      return code === 'Digit5';
    case 'target_prev':
      return (
        code === 'ArrowLeft' ||
        (isAzerty ? key === 'q' || code === 'KeyA' : key === 'a' || code === 'KeyA')
      );
    case 'target_next':
      return code === 'ArrowRight' || key === 'd' || code === 'KeyD';
    case 'skill_1':
      return (
        code === 'Digit1' ||
        (isAzerty ? key === 'a' || code === 'KeyQ' : key === 'q' || code === 'KeyQ')
      );
    case 'skill_2':
      return code === 'Digit2' || key === 'e' || code === 'KeyE';
    case 'skill_3':
      return (
        code === 'Digit3' ||
        (isAzerty ? key === 'z' || code === 'KeyW' : key === 'w' || code === 'KeyW')
      );
    default:
      return false;
  }
}

function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone: number,
  out: { x: number; y: number }
): void {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= deadzone) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  const invMag = 1 / mag;
  out.x = rawX * invMag * scaled;
  out.y = rawY * invMag * scaled;
}

function selectActiveGamepad(): Gamepad | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }
  const pads = navigator.getGamepads();
  if (!pads) return null;
  let fallback: Gamepad | null = null;
  for (let i = 0; i < pads.length; i++) {
    const gp = pads[i];
    if (!gp || !gp.connected) continue;
    if (gp.mapping === 'standard') return gp;
    if (!fallback) fallback = gp;
  }
  return fallback;
}

/**
 * Polls the W3C Gamepad API once per frame with strictly ZERO heap allocations.
 * Reuses a single module-level snapshot and emits edge-triggered button events
 * to registered `subscribeGamepadButtons` listeners.
 */
export function pollGamepadFrame(): Readonly<GamepadFrameSnapshot> {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastPollTimestampMs < SAME_FRAME_GUARD_MS) {
    return gamepadSnapshot;
  }
  lastPollTimestampMs = now;

  ensureGlobalInputListeners();

  const gp = selectActiveGamepad();
  if (!gp) {
    if (gamepadSnapshot.connected) {
      gamepadSnapshot.connected = false;
      gamepadSnapshot.gamepadId = '';
      gamepadSnapshot.moveX = 0;
      gamepadSnapshot.moveY = 0;
      gamepadSnapshot.lookX = 0;
      gamepadSnapshot.lookY = 0;
      gamepadSnapshot.ltValue = 0;
      gamepadSnapshot.rtValue = 0;
      for (let i = 0; i < ALL_BUTTON_NAMES.length; i++) {
        const name = ALL_BUTTON_NAMES[i];
        gamepadSnapshot.justReleased[name] = prevButtonState[name];
        gamepadSnapshot.justPressed[name] = false;
        gamepadSnapshot.buttons[name] = false;
        prevButtonState[name] = false;
      }
      if (gamepadConnectedFlag) {
        gamepadConnectedFlag = false;
        if (activeInputDevice === 'gamepad') {
          activeInputDevice = 'keyboard';
        }
        notifyPromptSubscribers();
      }
    } else {
      for (let i = 0; i < ALL_BUTTON_NAMES.length; i++) {
        const name = ALL_BUTTON_NAMES[i];
        gamepadSnapshot.justPressed[name] = false;
        gamepadSnapshot.justReleased[name] = false;
      }
    }
    return gamepadSnapshot;
  }

  gamepadSnapshot.connected = true;
  gamepadSnapshot.gamepadId = gp.id;
  if (!gamepadConnectedFlag) {
    gamepadConnectedFlag = true;
    notifyPromptSubscribers();
  }

  const axes = gp.axes;
  const rawLx = axes.length > 0 ? axes[0] : 0;
  const rawLy = axes.length > 1 ? axes[1] : 0;
  const rawRx = axes.length > 2 ? axes[2] : 0;
  const rawRy = axes.length > 3 ? axes[3] : 0;

  applyRadialDeadzone(rawLx, rawLy, STICK_DEADZONE, stickScratch);
  gamepadSnapshot.moveX = stickScratch.x;
  gamepadSnapshot.moveY = -stickScratch.y; // +1 forward (stick up)

  applyRadialDeadzone(rawRx, rawRy, STICK_DEADZONE, stickScratch);
  gamepadSnapshot.lookX = stickScratch.x;
  gamepadSnapshot.lookY = stickScratch.y;

  const gpButtons = gp.buttons;
  gamepadSnapshot.ltValue = gpButtons.length > 6 ? gpButtons[6].value : 0;
  gamepadSnapshot.rtValue = gpButtons.length > 7 ? gpButtons[7].value : 0;

  let anyGamepadActivity =
    gamepadSnapshot.moveX !== 0 ||
    gamepadSnapshot.moveY !== 0 ||
    gamepadSnapshot.lookX !== 0 ||
    gamepadSnapshot.lookY !== 0;

  for (let i = 0; i < GAMEPAD_BUTTON_MAP.length; i++) {
    const [idx, name] = GAMEPAD_BUTTON_MAP[i];
    const btn = idx < gpButtons.length ? gpButtons[idx] : undefined;
    const isTrigger = idx === 6 || idx === 7;
    const pressed = btn
      ? isTrigger
        ? btn.pressed || btn.value >= TRIGGER_PRESS_THRESHOLD
        : btn.pressed || btn.value > 0.5
      : false;
    const wasPressed = prevButtonState[name];

    gamepadSnapshot.buttons[name] = pressed;
    gamepadSnapshot.justPressed[name] = pressed && !wasPressed;
    gamepadSnapshot.justReleased[name] = !pressed && wasPressed;
    prevButtonState[name] = pressed;

    if (pressed) {
      anyGamepadActivity = true;
    }
  }

  if (anyGamepadActivity && activeInputDevice !== 'gamepad') {
    setActiveInputDevice('gamepad');
  }

  // Emit edge-triggered button callbacks to UI / modal listeners
  if (buttonListeners.size > 0) {
    for (let i = 0; i < ALL_BUTTON_NAMES.length; i++) {
      const name = ALL_BUTTON_NAMES[i];
      if (gamepadSnapshot.justPressed[name]) {
        buttonListeners.forEach((listener) => listener(name, gamepadSnapshot));
      }
    }
  }

  return gamepadSnapshot;
}

/**
 * Returns the latest polled Gamepad snapshot without re-polling or allocating.
 */
export function getGamepadSnapshot(): Readonly<GamepadFrameSnapshot> {
  return gamepadSnapshot;
}

/**
 * Subscribes to rising-edge Gamepad button press events (`A`, `B`, `X`, `Y`, `LB`, `RB`,
 * `START`, `SELECT`, `DPAD_*`, etc.) for clean menu/HUD/battle integration.
 */
export function subscribeGamepadButtons(listener: GamepadButtonListener): () => void {
  ensureGlobalInputListeners();
  buttonListeners.add(listener);
  return () => {
    buttonListeners.delete(listener);
  };
}

function ensureGlobalInputListeners(): void {
  if (listenersInitialized || typeof window === 'undefined') return;
  listenersInitialized = true;

  window.addEventListener(
    'keydown',
    () => {
      if (activeInputDevice !== 'keyboard') {
        setActiveInputDevice('keyboard');
      }
    },
    { passive: true }
  );

  window.addEventListener(
    'mousedown',
    () => {
      if (activeInputDevice !== 'keyboard') {
        setActiveInputDevice('keyboard');
      }
    },
    { passive: true }
  );

  window.addEventListener(
    'mousemove',
    (e: MouseEvent) => {
      if (!mousePosInitialized) {
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        mousePosInitialized = true;
        return;
      }
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (activeInputDevice !== 'keyboard' && dx * dx + dy * dy > 36) {
        setActiveInputDevice('keyboard');
      }
    },
    { passive: true }
  );

  window.addEventListener('gamepadconnected', () => {
    if (!gamepadConnectedFlag) {
      gamepadConnectedFlag = true;
      notifyPromptSubscribers();
    }
  });

  window.addEventListener('gamepaddisconnected', () => {
    const stillConnected = selectActiveGamepad() !== null;
    if (!stillConnected && gamepadConnectedFlag) {
      gamepadConnectedFlag = false;
      if (activeInputDevice === 'gamepad') {
        activeInputDevice = 'keyboard';
      }
      notifyPromptSubscribers();
    }
  });
}

function subscribePromptStore(listener: () => void): () => void {
  ensureGlobalInputListeners();
  promptSubscribers.add(listener);
  return () => {
    promptSubscribers.delete(listener);
  };
}

function getPromptSnapshot(): InputPromptsSnapshot {
  return cachedPromptSnapshot;
}

/**
 * React hook returning live auto-switching input prompts (`keyboard` AZERTY/QWERTY vs `gamepad`).
 */
export function useInputPrompts(): InputPromptsSnapshot {
  return useSyncExternalStore(subscribePromptStore, getPromptSnapshot, getPromptSnapshot);
}
