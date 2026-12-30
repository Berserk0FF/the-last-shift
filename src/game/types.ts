export type GamePhase =
  | 'menu'
  | 'playing'
  | 'paused'
  | 'inventory'
  | 'document'
  | 'keypad'
  | 'hiding'
  | 'dying'
  | 'gameover'
  | 'victory';

export type QualityPreset = 'low' | 'medium' | 'high';
export type LanguageCode = 'pt-BR' | 'en';

export type EnemyState =
  | 'patrol'
  | 'investigate'
  | 'suspicious'
  | 'chase'
  | 'search'
  | 'return';

export type ItemCategory = 'key' | 'battery' | 'fuse' | 'document' | 'card' | 'story';

export interface InventoryItem {
  id: string;
  name: string;
  category: ItemCategory;
  description: string;
  consumable?: boolean;
  icon: string;
  quantity: number;
  documentText?: string;
  documentAuthor?: string;
  documentDate?: string;
}

export interface MissionStep {
  id: string;
  title: string;
  description: string;
  completed: boolean;
}

export interface GameSettings {
  quality: QualityPreset;
  sensitivity: number; // 0.3 .. 2.0
  masterVolume: number; // 0 .. 1
  sfxVolume: number; // 0 .. 1
  musicVolume: number; // 0 .. 1
  vibration: boolean;
  language: LanguageCode;
  touchScale: number; // 0.8 .. 1.3
  touchOpacity: number; // 0.4 .. 1.0
  showTouchControls: 'auto' | 'always' | 'never';
}

export interface SaveData {
  version: number;
  timestamp: number;
  chapter: number;
  chapterName: string;
  playTimeSeconds: number;
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    crouching: boolean;
    flashlightOn: boolean;
    battery: number;
  };
  enemy: {
    x: number;
    z: number;
    yaw: number;
    state: EnemyState;
  };
  world: {
    powerRestored: boolean;
    unlockedDoors: string[];
    openDoors: string[];
    collectedIds: string[];
    readDocuments: string[];
    visitedZones: string[];
    checkpointId: string;
    exitUnlocked: boolean;
  };
  inventory: InventoryItem[];
  missionIndex: number;
  completedMissions: string[];
  encounters: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface AABB {
  id?: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocksLight?: boolean;
  isDoor?: boolean;
  doorId?: string;
}

export interface InteractableTarget {
  id: string;
  kind: 'door' | 'pickup' | 'document' | 'locker' | 'breaker' | 'keypad' | 'wallnote' | 'inspect';
  label: string;
  sublabel?: string;
  worldX: number;
  worldY: number;
  worldZ: number;
  locked?: boolean;
  distance: number;
}

export interface NoiseEvent {
  x: number;
  z: number;
  radius: number;
  intensity: number; // 0..1
  source: 'footstep' | 'run' | 'door' | 'breaker' | 'keypad' | 'locker';
}

export interface HUDStateSnapshot {
  phase: GamePhase;
  battery: number;
  flashlightOn: boolean;
  stamina: number;
  crouching: boolean;
  hiding: boolean;
  running: boolean;
  powerRestored: boolean;
  zoneName: string;
  missionTitle: string;
  missionDescription: string;
  enemyState: EnemyState;
  dangerLevel: number; // 0..1
  interactTarget: InteractableTarget | null;
  inventoryCount: number;
  inventoryMax: number;
  documentsRead: number;
  totalDocuments: number;
  playTimeSeconds: number;
  encounters: number;
  pointerLocked: boolean;
  saveIndicator: boolean;
  hasSave: boolean;
  chapterName: string;
}

export interface ToastMessage {
  id: number;
  text: string;
  kind: 'info' | 'warning' | 'objective' | 'item' | 'danger';
  durationMs: number;
}
