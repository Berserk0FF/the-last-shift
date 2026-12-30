import * as THREE from 'three';
import type {
  GamePhase,
  GameSettings,
  HUDStateSnapshot,
  InteractableTarget,
  InventoryItem,
  SaveData,
} from '../types.ts';
import { getLocale } from '../i18n/en.ts';
import type { LocalePack } from '../i18n/ptBR.ts';
import { HospitalLevel } from '../world/HospitalLevel.ts';
import { LightingSystem } from './LightingSystem.ts';
import { AudioManager } from './AudioManager.ts';
import { DEFAULT_SETTINGS, SaveSystem } from './SaveSystem.ts';
import { CameraController } from '../player/CameraController.ts';
import { PlayerController } from '../player/PlayerController.ts';
import { InventorySystem, MAX_UTILITY_SLOTS } from '../systems/InventorySystem.ts';
import { MissionSystem } from '../systems/MissionSystem.ts';
import { InteractionSystem } from '../systems/InteractionSystem.ts';
import { EnemyAI } from '../ai/EnemyAI.ts';
import { UIManager } from '../ui/UIManager.ts';

const EXIT_CODE = '4719';
const TOTAL_DOCUMENTS = 5;

export class GameManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;

  private readonly saveSystem = new SaveSystem();
  private settings: GameSettings;
  private locale: LocalePack;

  private readonly level: HospitalLevel;
  private readonly lighting: LightingSystem;
  private readonly audio: AudioManager;
  private readonly cameraCtrl: CameraController;
  private readonly player: PlayerController;
  private readonly inventory = new InventorySystem();
  private readonly missions: MissionSystem;
  private readonly interaction = new InteractionSystem();
  private readonly enemy: EnemyAI;
  private readonly ui: UIManager;

  private phase: GamePhase = 'menu';
  private powerRestored = false;
  private exitUnlocked = false;
  private readDocuments = new Set<string>();
  private visitedZones = new Set<string>();
  private checkpointId = 'spawn';
  private playTimeSeconds = 0;
  private encounters = 0;

  private lastTarget: InteractableTarget | null = null;
  private pointerLocked = false;
  private intentionalUnlock = false;
  private saveIndicatorTimer = 0;
  private autosaveTimer = 0;
  private deathTimer = 0;
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private dragLookActive = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private prevReturnPhase: GamePhase = 'playing';

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.canvas = canvas;
    this.settings = this.saveSystem.loadSettings();
    this.locale = getLocale(this.settings.language);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();

    // Build modular systems
    this.level = new HospitalLevel();
    this.scene.add(this.level.group);

    this.lighting = new LightingSystem(this.scene, this.level.fixtures);
    this.lighting.applyQuality(this.settings.quality, this.renderer);

    this.audio = new AudioManager(this.settings);
    this.cameraCtrl = new CameraController(window.innerWidth / Math.max(1, window.innerHeight));
    this.player = new PlayerController(this.cameraCtrl);
    this.missions = new MissionSystem(this.locale.missions);

    this.enemy = new EnemyAI();
    this.scene.add(this.enemy.mesh);

    this.ui = new UIManager(uiRoot, this.locale, this.settings, {
      onContinue: () => this.continueOrLoad(),
      onNewGame: () => this.startNewGame(),
      onLoadGame: () => this.continueOrLoad(),
      onResume: () => this.setPhase('playing'),
      onReloadCheckpoint: () => this.continueOrLoad(),
      onMainMenu: () => this.goToMenu(),
      onInteract: () => this.handleInteract(),
      onToggleFlashlight: () => this.toggleFlashlight(),
      onToggleCrouch: () => this.player.toggleCrouch(),
      onToggleInventory: () => this.toggleInventory(),
      onTogglePause: () => this.togglePause(),
      onUseItem: (id) => this.useInventoryItem(id),
      onInspectDoc: (item) => {
        this.prevReturnPhase = 'inventory';
        this.ui.openDocument(item);
        this.setPhase('document');
      },
      onCloseModal: () => {
        const back = this.phase === 'document' && this.prevReturnPhase === 'inventory' ? 'inventory' : 'playing';
        this.prevReturnPhase = 'playing';
        this.setPhase(back);
      },
      onSubmitKeypad: (code) => this.submitKeypadCode(code),
      onUpdateSettings: (partial) => this.updateSettings(partial),
      onResetSettings: () => this.updateSettings({ ...DEFAULT_SETTINGS }),
      onTouchMove: (x, y) => {
        this.player.touchMoveX = x;
        this.player.touchMoveY = y;
      },
      onTouchLook: (dx, dy) => {
        if (this.phase === 'playing' || this.phase === 'hiding') {
          this.cameraCtrl.rotate(dx, dy, this.settings.sensitivity);
        }
      },
      onTouchRun: (r) => {
        this.player.touchRun = r;
      },
      onRequestPointerLock: () => this.requestPointerLock(),
    });

    this.wireCallbacks();
    this.bindInputListeners();
    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private wireCallbacks(): void {
    this.player.onFootstep = (running, crouching, noise) => {
      this.audio.playFootstep(running, crouching);
      const inOpeningGrace = this.playTimeSeconds < 25 && this.player.z > 2.2;
      if (!crouching && !inOpeningGrace) {
        this.enemy.hearNoise(noise, this.level);
      }
    };

    this.enemy.onStep = (x, z, running) => {
      this.audio.playCreatureStep(x, z, running);
    };

    this.enemy.onStateChange = (next, prev) => {
      if (next === 'chase' && prev !== 'chase') {
        this.encounters += 1;
        this.audio.playAlertSting();
        this.cameraCtrl.addShake(0.42);
        this.vibrate([80, 40, 120]);
        this.ui.pushToast(this.locale.toasts.dangerNear, 'danger', 2400);
      }
    };

    this.enemy.onCatchPlayer = () => {
      if (this.phase === 'dying' || this.phase === 'gameover') return;
      this.startDeathSequence();
    };
  }

  private bindInputListeners(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.renderer.setSize(w, h, false);
      this.cameraCtrl.setAspect(w, h);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'KeyI') {
        if (this.phase === 'playing' || this.phase === 'inventory' || this.phase === 'hiding') {
          e.preventDefault();
          this.toggleInventory();
        }
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.phase === 'document' || this.phase === 'keypad' || this.phase === 'inventory') {
          this.setPhase('playing');
        } else if (this.phase === 'playing' || this.phase === 'hiding' || this.phase === 'paused') {
          this.togglePause();
        }
        return;
      }
      if (this.phase !== 'playing' && this.phase !== 'hiding') return;

      this.player.setKey(e.code, true);
      if (e.code === 'KeyE') {
        this.handleInteract();
      } else if (e.code === 'KeyF') {
        this.toggleFlashlight();
      } else if (e.code === 'KeyC' || e.code === 'ControlLeft') {
        this.player.toggleCrouch();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.player.setKey(e.code, false);
    });

    // Desktop mouse look (Pointer Lock with seamless drag-look fallback)
    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.pointerLocked;
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (wasLocked && !this.pointerLocked) {
        if (this.intentionalUnlock) {
          this.intentionalUnlock = false;
        } else if (this.phase === 'playing' || this.phase === 'hiding') {
          // Pressing Escape exits pointer lock in browsers — pause cleanly
          this.setPhase('paused');
        }
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      this.audio.unlock();
      if (this.phase !== 'playing' && this.phase !== 'hiding') return;
      if (e.button === 0) {
        this.dragLookActive = true;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
        this.requestPointerLock();
      }
    });

    window.addEventListener('mouseup', () => {
      this.dragLookActive = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.phase !== 'playing' && this.phase !== 'hiding') return;
      if (this.pointerLocked) {
        this.cameraCtrl.rotate(e.movementX, e.movementY, this.settings.sensitivity);
      } else if (this.dragLookActive) {
        const dx = e.clientX - this.dragLastX;
        const dy = e.clientY - this.dragLastY;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
        this.cameraCtrl.rotate(dx * 1.6, dy * 1.6, this.settings.sensitivity);
      }
    });
  }

  private requestPointerLock(): void {
    if (this.ui.isTouchVisible()) return;
    try {
      this.canvas.requestPointerLock?.();
    } catch {
      // Fallback drag look remains active
    }
  }

  private releasePointerLock(): void {
    try {
      if (document.pointerLockElement) {
        this.intentionalUnlock = true;
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  private setPhase(next: GamePhase): void {
    this.phase = next;
    if (next !== 'playing' && next !== 'hiding') {
      this.player.clearInputs();
      this.releasePointerLock();
    }
  }

  private vibrate(pattern: number | number[]): void {
    if (!this.settings.vibration) return;
    try {
      navigator.vibrate?.(pattern);
    } catch {
      // Unsupported device
    }
  }

  private updateSettings(partial: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.saveSystem.saveSettings(this.settings);
    this.audio.applySettings(this.settings);
    this.lighting.applyQuality(this.settings.quality, this.renderer);
    if (partial.language) {
      this.locale = getLocale(partial.language);
      this.ui.setLocale(this.locale);
    }
    this.ui.setSettings(this.settings);
  }

  private startNewGame(): void {
    this.audio.unlock();
    this.inventory.clear();
    this.missions.reset(this.locale.missions);
    this.powerRestored = false;
    this.exitUnlocked = false;
    this.readDocuments.clear();
    this.visitedZones.clear();
    this.checkpointId = 'spawn';
    this.playTimeSeconds = 0;
    this.encounters = 0;
    this.lighting.battery = 100;
    this.lighting.flashlightOn = true;
    this.lighting.setPowerRestored(false);
    this.level.setPowerVisuals(false);
    this.level.setExitUnlockedVisuals(false);

    // Reset pickups
    for (const p of this.level.pickups.values()) {
      p.collected = false;
      p.mesh.visible = true;
    }

    // Reset doors
    for (const d of this.level.doors.values()) {
      d.isOpen = false;
      d.targetAngle = d.closedYaw;
      d.currentAngle = d.closedYaw;
      d.pivot.rotation.y = d.closedYaw;
      d.isLocked = Boolean(d.requiresKey || d.requiresPower || d.requiresCode);
    }

    this.player.reset(0, 8.2, 0, 0);
    // Start creature patrolling far west/infirmary so intro feels eerie & safe
    this.enemy.reset(-11.2, -7.5, Math.PI / 2);

    this.saveCurrentState(false);
    this.setPhase('playing');
    this.ui.pushToast(`${this.locale.toasts.newObjective}: ${this.missions.getCurrent().title}`, 'objective');
  }

  private continueOrLoad(): void {
    this.audio.unlock();
    const save = this.saveSystem.loadGame();
    if (!save) {
      this.startNewGame();
      return;
    }
    this.applySaveData(save);
    this.setPhase('playing');
    this.ui.pushToast(this.locale.menu.saveSlotLabel, 'info', 2000);
  }

  private applySaveData(save: SaveData): void {
    this.powerRestored = save.world.powerRestored;
    this.exitUnlocked = save.world.exitUnlocked;
    this.readDocuments = new Set(save.world.readDocuments);
    this.visitedZones = new Set(save.world.visitedZones);
    this.checkpointId = save.world.checkpointId;
    this.playTimeSeconds = save.playTimeSeconds;
    this.encounters = save.encounters;

    this.lighting.battery = save.player.battery;
    this.lighting.flashlightOn = save.player.flashlightOn;
    this.lighting.setPowerRestored(this.powerRestored);
    this.level.setPowerVisuals(this.powerRestored);
    this.level.setExitUnlockedVisuals(this.exitUnlocked);

    this.inventory.load(save.inventory);
    this.missions.load(save.missionIndex, save.completedMissions);

    const collectedSet = new Set(save.world.collectedIds);
    for (const p of this.level.pickups.values()) {
      p.collected = collectedSet.has(p.id);
      p.mesh.visible = !p.collected;
    }

    const unlockedSet = new Set(save.world.unlockedDoors);
    const openSet = new Set(save.world.openDoors);
    for (const d of this.level.doors.values()) {
      const initiallyLocked = Boolean(d.requiresKey || d.requiresPower || d.requiresCode);
      d.isLocked = initiallyLocked && !unlockedSet.has(d.id);
      d.isOpen = openSet.has(d.id);
      d.targetAngle = d.isOpen ? d.openYaw : d.closedYaw;
      d.currentAngle = d.targetAngle;
      d.pivot.rotation.y = d.currentAngle;
    }

    this.player.reset(save.player.x, save.player.z, save.player.yaw, save.player.pitch);
    this.player.crouching = save.player.crouching;

    // Keep creature at a fair distance when loading a checkpoint
    const dToEnemy = Math.hypot(save.enemy.x - save.player.x, save.enemy.z - save.player.z);
    if (dToEnemy < 5.5) {
      this.enemy.reset(-10.5, -7.5, 0);
    } else {
      this.enemy.reset(save.enemy.x, save.enemy.z, save.enemy.yaw);
    }
    this.enemy.setAggression(this.powerRestored ? 1.15 : 1.0);
  }

  private saveCurrentState(showBadge = true): void {
    const unlockedDoors: string[] = [];
    const openDoors: string[] = [];
    for (const d of this.level.doors.values()) {
      if (!d.isLocked) unlockedDoors.push(d.id);
      if (d.isOpen) openDoors.push(d.id);
    }
    const collectedIds: string[] = [];
    for (const p of this.level.pickups.values()) {
      if (p.collected) collectedIds.push(p.id);
    }

    const data: SaveData = {
      version: 1,
      timestamp: Date.now(),
      chapter: 1,
      chapterName: this.locale.chapter1,
      playTimeSeconds: this.playTimeSeconds,
      player: {
        x: this.player.x,
        y: 0,
        z: this.player.z,
        yaw: this.cameraCtrl.yaw,
        pitch: this.cameraCtrl.pitch,
        crouching: this.player.crouching,
        flashlightOn: this.lighting.flashlightOn,
        battery: this.lighting.battery,
      },
      enemy: {
        x: this.enemy.x,
        z: this.enemy.z,
        yaw: this.enemy.yaw,
        state: 'patrol',
      },
      world: {
        powerRestored: this.powerRestored,
        unlockedDoors,
        openDoors,
        collectedIds,
        readDocuments: Array.from(this.readDocuments),
        visitedZones: Array.from(this.visitedZones),
        checkpointId: this.checkpointId,
        exitUnlocked: this.exitUnlocked,
      },
      inventory: this.inventory.serialize(),
      missionIndex: this.missions.getIndex(),
      completedMissions: this.missions.getCompletedIds(),
      encounters: this.encounters,
    };

    if (this.saveSystem.saveGame(data) && showBadge) {
      this.saveIndicatorTimer = 2.4;
    }
  }

  private goToMenu(): void {
    this.setPhase('menu');
    this.enemy.reset(-11.2, -7.5, 0);
  }

  private togglePause(): void {
    if (this.phase === 'playing' || this.phase === 'hiding') {
      this.setPhase('paused');
    } else if (this.phase === 'paused') {
      this.setPhase(this.player.hiding ? 'hiding' : 'playing');
    }
  }

  private toggleInventory(): void {
    if (this.phase === 'inventory') {
      this.setPhase(this.player.hiding ? 'hiding' : 'playing');
    } else if (this.phase === 'playing' || this.phase === 'hiding') {
      this.setPhase('inventory');
    }
  }

  private toggleFlashlight(): void {
    this.audio.unlock();
    this.lighting.toggleFlashlight();
    this.audio.playFlashlightClick();
  }

  private useInventoryItem(itemId: string): void {
    const item = this.inventory.getItem(itemId);
    if (!item) return;
    if (item.category === 'battery') {
      if (this.lighting.rechargeBattery(65)) {
        this.inventory.consumeItem(itemId);
        this.lighting.flashlightOn = true;
        this.audio.playPickup();
        this.ui.pushToast(this.locale.toasts.batteryUsed, 'item');
      } else {
        this.ui.pushToast(this.locale.toasts.batteryFull, 'info');
      }
    }
  }

  private handleInteract(): void {
    this.audio.unlock();
    if (this.phase === 'hiding') {
      this.player.exitLocker();
      this.audio.playLocker();
      this.setPhase('playing');
      return;
    }
    if (this.phase !== 'playing') return;

    const target = this.lastTarget;
    if (!target) return;

    if (target.kind === 'pickup' || target.kind === 'document') {
      const entity = this.level.pickups.get(target.id);
      if (!entity || entity.collected) return;
      const itemDef = this.locale.items[entity.itemId];
      if (!itemDef) return;

      const added = this.inventory.addItem(itemDef);
      if (!added.ok && added.reason === 'full') {
        this.ui.pushToast(this.locale.toasts.inventoryFull, 'warning');
        return;
      }

      entity.collected = true;
      entity.mesh.visible = false;
      this.audio.playPickup();

      if (target.kind === 'document') {
        this.readDocuments.add(entity.itemId);
        this.prevReturnPhase = 'playing';
        this.ui.openDocument(itemDef);
        this.setPhase('document');
        this.onStoryItemCollected(entity.itemId);
      } else {
        this.ui.pushToast(`${this.locale.toasts.pickedUp} ${itemDef.name}`, 'item');
        this.onStoryItemCollected(entity.itemId);
      }
      this.saveCurrentState(true);
      return;
    }

    if (target.kind === 'door') {
      const door = this.level.doors.get(target.id);
      if (!door) return;

      if (door.isExitDoor) {
        if (this.exitUnlocked) {
          door.isLocked = false;
          door.isOpen = true;
          door.targetAngle = door.openYaw;
          this.triggerVictory();
        } else {
          this.audio.playDoorLocked();
          this.ui.pushToast(this.locale.prompts.exitLocked, 'warning');
        }
        return;
      }

      if (door.isLocked) {
        if (door.requiresPower && !this.powerRestored) {
          this.audio.playDoorLocked();
          this.ui.pushToast(this.locale.prompts.lockedArchivePower, 'warning');
          return;
        }
        if (door.requiresKey && !this.inventory.hasItem(door.requiresKey)) {
          this.audio.playDoorLocked();
          this.ui.pushToast(
            door.id === 'door_admin' ? this.locale.prompts.lockedAdmin : this.locale.prompts.lockedArchiveKey,
            'warning'
          );
          return;
        }
        door.isLocked = false;
        this.ui.pushToast(this.locale.toasts.doorUnlocked, 'objective');
        if (door.id === 'door_admin') {
          this.completeMission('m2_admin_key');
          this.checkpointId = 'admin';
          this.saveCurrentState(true);
        }
      }

      door.isOpen = !door.isOpen;
      door.targetAngle = door.isOpen ? door.openYaw : door.closedYaw;
      this.audio.playDoor(door.isOpen);
      this.enemy.hearNoise(
        { x: door.worldX, z: door.worldZ, radius: 9.5, intensity: 0.45, source: 'door' },
        this.level
      );
      return;
    }

    if (target.kind === 'locker') {
      const locker = this.level.lockers.get(target.id);
      if (!locker) return;
      this.enemy.notifyPlayerEnteredLocker(this.player.x, this.player.z, this.level);
      this.player.enterLocker(locker);
      this.audio.playLocker();
      this.setPhase('hiding');
      return;
    }

    if (target.kind === 'breaker') {
      if (this.powerRestored) return;
      if (!this.inventory.hasItem('fuse_main')) {
        this.audio.playDoorLocked();
        this.ui.pushToast(this.locale.prompts.breakerNeedFuse, 'warning');
        return;
      }
      this.inventory.consumeItem('fuse_main');
      this.powerRestored = true;
      this.lighting.setPowerRestored(true);
      this.level.setPowerVisuals(true);
      this.audio.playBreakerRestore();
      this.ui.triggerFlash('#c8e8d4', 0.42);
      this.cameraCtrl.addShake(0.35);
      this.vibrate([120, 60, 120]);
      this.ui.pushToast(this.locale.toasts.powerRestored, 'danger', 4500);
      this.completeMission('m3_restore_power');
      this.enemy.setAggression(1.16);
      this.enemy.hearNoise(
        { x: this.level.breakerPos.x, z: this.level.breakerPos.z, radius: 24, intensity: 1.0, source: 'breaker' },
        this.level
      );
      this.checkpointId = 'power_restored';
      this.saveCurrentState(true);
      return;
    }

    if (target.kind === 'keypad') {
      if (this.exitUnlocked) {
        this.triggerVictory();
      } else {
        this.setPhase('keypad');
      }
    }
  }

  private onStoryItemCollected(itemId: string): void {
    if (itemId === 'doc_reception') {
      this.completeMission('m1_reception');
    } else if (itemId === 'doc_lumina') {
      this.completeMission('m4_dossier');
      this.enemy.setAggression(1.24);
      this.audio.playAlertSting();
      // Cue dramatic tension: move creature closer to main corridor if far away
      if (Math.hypot(this.enemy.x - 10, this.enemy.z - 0) > 12) {
        this.enemy.x = -2.0;
        this.enemy.z = 0;
        this.enemy.setState('investigate');
      }
      this.enemy.hearNoise(
        { x: this.player.x, z: this.player.z, radius: 26, intensity: 0.9, source: 'door' },
        this.level
      );
      this.checkpointId = 'dossier';
    }
  }

  private completeMission(id: string): void {
    const next = this.missions.complete(id);
    if (next) {
      this.ui.pushToast(`${this.locale.toasts.newObjective}: ${next.title}`, 'objective', 3800);
    }
  }

  private submitKeypadCode(code: string): boolean {
    if (code === EXIT_CODE) {
      this.exitUnlocked = true;
      this.level.setExitUnlockedVisuals(true);
      const exitDoor = this.level.doors.get('door_exit');
      if (exitDoor) {
        exitDoor.isLocked = false;
        exitDoor.isOpen = true;
        exitDoor.targetAngle = exitDoor.openYaw;
      }
      this.audio.playKeypadBeep(true, false);
      this.ui.pushToast(this.locale.toasts.codeAccepted, 'objective', 4000);
      this.setPhase('playing');
      this.saveCurrentState(true);
      return true;
    }

    this.audio.playKeypadBeep(false, true);
    this.ui.pushToast(this.locale.toasts.codeWrong, 'danger', 2000);
    this.enemy.hearNoise(
      { x: this.level.keypadPos.x, z: this.level.keypadPos.z, radius: 14, intensity: 0.7, source: 'keypad' },
      this.level
    );
    return false;
  }

  private startDeathSequence(): void {
    this.setPhase('dying');
    this.deathTimer = 1.15;
    this.audio.playDeathSting();
    this.ui.triggerFlash('#9c120e', 0.65);
    this.cameraCtrl.addShake(1.0);
    this.vibrate([220, 60, 300]);
  }

  private triggerVictory(): void {
    this.missions.complete('m5_escape');
    this.saveSystem.clearSave();
    this.audio.playKeypadBeep(true, false);
    this.setPhase('victory');
  }

  private loop = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.elapsedSec += dt;

    if (this.saveIndicatorTimer > 0) {
      this.saveIndicatorTimer = Math.max(0, this.saveIndicatorTimer - dt);
    }

    if (this.phase === 'menu') {
      // Moody live camera drift inside Hospital Santa Helena Reception
      const cx = Math.sin(this.elapsedSec * 0.16) * 2.2;
      const cz = 7.4 + Math.cos(this.elapsedSec * 0.12) * 0.9;
      this.cameraCtrl.lookAtWorld(cx, 1.72, cz, Math.sin(this.elapsedSec * 0.1) * 0.6, 1.5, -2.0);
      this.lighting.update(dt, this.elapsedSec, this.cameraCtrl.camera, false, false);
      this.enemy.update(dt, this.elapsedSec, this.level, {
        px: 0,
        pz: 8,
        flashlightOn: false,
        crouching: true,
        hiding: true,
        powerRestored: false,
      }, false);
    } else if (this.phase === 'dying') {
      this.deathTimer -= dt;
      // Snap camera aggressively toward creature's deformed face
      this.cameraCtrl.lookAtWorld(
        this.player.x,
        1.55,
        this.player.z,
        this.enemy.x + (Math.random() - 0.5) * 0.12,
        1.92 + (Math.random() - 0.5) * 0.1,
        this.enemy.z
      );
      this.lighting.update(dt, this.elapsedSec, this.cameraCtrl.camera, false, false);
      if (this.deathTimer <= 0) {
        this.setPhase('gameover');
      }
    } else {
      const activePlay = this.phase === 'playing' || this.phase === 'hiding';
      if (activePlay) {
        this.playTimeSeconds += dt;
        this.autosaveTimer += dt;
        if (this.autosaveTimer > 45 && !this.player.hiding && this.enemy.state !== 'chase') {
          this.autosaveTimer = 0;
          this.saveCurrentState(true);
        }
      }

      this.player.update(dt, this.elapsedSec, this.level, this.enemy.dangerLevel, activePlay);
      this.level.updateDoors(dt);
      this.lighting.update(dt, this.elapsedSec, this.cameraCtrl.camera, activePlay, this.player.hiding);

      const inOpeningGrace = this.playTimeSeconds < 25 && this.player.z > 2.2;
      this.enemy.update(
        dt,
        this.elapsedSec,
        this.level,
        {
          px: this.player.x,
          pz: this.player.z,
          flashlightOn: inOpeningGrace ? false : this.lighting.flashlightOn,
          crouching: inOpeningGrace ? true : this.player.crouching,
          hiding: inOpeningGrace ? true : this.player.hiding,
          powerRestored: this.powerRestored,
        },
        activePlay
      );

      // Walk through unlocked exit door triggers escape victory!
      if (this.exitUnlocked && this.player.x > 12.6 && Math.abs(this.player.z - 5.5) < 1.2) {
        this.triggerVictory();
      }

      const fwd = this.cameraCtrl.getForwardXZ();
      this.audio.updateListener(this.player.x, 1.6, this.player.z, fwd.x, fwd.z);
      this.audio.updateAtmosphere(
        this.elapsedSec,
        this.enemy.x,
        this.enemy.z,
        this.enemy.state,
        this.enemy.dangerLevel,
        activePlay
      );

      // Update center-screen interaction target
      this.lastTarget = this.interaction.findTarget(
        this.player.x,
        1.6,
        this.player.z,
        fwd.x,
        fwd.z,
        this.level,
        this.inventory,
        this.powerRestored,
        this.exitUnlocked,
        this.player.hiding,
        this.locale
      );
    }

    this.renderer.render(this.scene, this.cameraCtrl.camera);

    const zoneKey = this.level.getZoneKeyAt(this.player.x, this.player.z);
    this.visitedZones.add(zoneKey);
    const mission = this.missions.getCurrent();

    const snapshot: HUDStateSnapshot = {
      phase: this.phase,
      battery: this.lighting.battery,
      flashlightOn: this.lighting.flashlightOn,
      stamina: this.player.stamina,
      crouching: this.player.crouching,
      hiding: this.player.hiding,
      running: this.player.running,
      powerRestored: this.powerRestored,
      zoneName: this.locale.zones[zoneKey] ?? this.locale.subtitle,
      missionTitle: mission.title,
      missionDescription: mission.description,
      enemyState: this.enemy.state,
      dangerLevel: this.enemy.dangerLevel,
      interactTarget: this.lastTarget,
      inventoryCount: this.inventory.getUtilityCount(),
      inventoryMax: MAX_UTILITY_SLOTS,
      documentsRead: this.readDocuments.size,
      totalDocuments: TOTAL_DOCUMENTS,
      playTimeSeconds: this.playTimeSeconds,
      encounters: this.encounters,
      pointerLocked: this.pointerLocked,
      saveIndicator: this.saveIndicatorTimer > 0,
      hasSave: this.saveSystem.hasSave(),
      chapterName: this.locale.chapter1,
    };

    this.ui.update(snapshot, this.inventory.getUtilityItems(), this.inventory.getDocuments());
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.renderer.dispose();
  }
}
