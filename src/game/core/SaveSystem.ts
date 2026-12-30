import type { GameSettings, SaveData } from '../types.ts';

export const SAVE_STORAGE_KEY = 'the_last_shift_save_v1';
export const SETTINGS_STORAGE_KEY = 'the_last_shift_settings_v1';
export const SAVE_VERSION = 1;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: 'medium',
  sensitivity: 1.0,
  masterVolume: 0.85,
  sfxVolume: 0.9,
  musicVolume: 0.65,
  vibration: true,
  language: 'pt-BR',
  touchScale: 1.0,
  touchOpacity: 0.78,
  showTouchControls: 'auto',
};

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export class SaveSystem {
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
  }

  public hasSave(): boolean {
    if (!this.storage) return false;
    try {
      return this.storage.getItem(SAVE_STORAGE_KEY) !== null;
    } catch {
      return false;
    }
  }

  public saveGame(data: SaveData): boolean {
    if (!this.storage) return false;
    try {
      const payload: SaveData = { ...data, version: SAVE_VERSION, timestamp: Date.now() };
      this.storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public loadGame(): SaveData | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SaveData;
      if (!parsed || parsed.version !== SAVE_VERSION || !parsed.player || !parsed.world) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  public clearSave(): void {
    try {
      this.storage?.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
  }

  public saveSettings(settings: GameSettings): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }

  public loadSettings(): GameSettings {
    if (!this.storage) return { ...DEFAULT_SETTINGS };
    try {
      const raw = this.storage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }
}
