/**
 * Déclarations TypeScript strictes pour les APIs navigateur expérimentales ou préfixées.
 * Élimine totalement les casts `as any` (CWE-843).
 */

interface ScreenDetailed extends Screen {
  readonly availLeft: number;
  readonly availTop: number;
  readonly isPrimary: boolean;
  readonly isInternal: boolean;
  readonly devicePixelRatio: number;
  readonly label: string;
}

interface ScreenDetails extends EventTarget {
  readonly screens: ReadonlyArray<ScreenDetailed>;
  readonly currentScreen: ScreenDetailed;
}

interface Screen {
  readonly isExtended?: boolean;
  readonly availLeft?: number;
  readonly availTop?: number;
  addEventListener?(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): void;
  removeEventListener?(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions
  ): void;
}

interface Window {
  getScreenDetails?: () => Promise<ScreenDetails>;
  webkitAudioContext?: typeof AudioContext;
  __TAURI_INTERNALS__?: Record<string, unknown>;
}

interface HTMLCanvasElement {
  captureStream(frameRequestRate?: number): MediaStream;
}
