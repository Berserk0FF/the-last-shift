import type { InteractableTarget } from '../types.ts';
import type { LocalePack } from '../i18n/ptBR.ts';
import type { HospitalLevel } from '../world/HospitalLevel.ts';
import type { InventorySystem } from './InventorySystem.ts';

const MAX_INTERACT_DIST = 2.65;

export class InteractionSystem {
  public findTarget(
    px: number,
    py: number,
    pz: number,
    forwardX: number,
    forwardZ: number,
    level: HospitalLevel,
    inventory: InventorySystem,
    powerRestored: boolean,
    exitUnlocked: boolean,
    hiding: boolean,
    locale: LocalePack
  ): InteractableTarget | null {
    if (hiding) {
      return {
        id: 'exit_locker',
        kind: 'locker',
        label: locale.prompts.exitLocker,
        worldX: px,
        worldY: py,
        worldZ: pz,
        distance: 0,
      };
    }

    const candidates: Array<InteractableTarget & { score: number }> = [];

    const consider = (
      id: string,
      kind: InteractableTarget['kind'],
      label: string,
      wx: number,
      wy: number,
      wz: number,
      maxDist = MAX_INTERACT_DIST,
      sublabel?: string,
      locked?: boolean
    ) => {
      const dx = wx - px;
      const dz = wz - pz;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist || dist < 0.05) return;

      const dirX = dx / dist;
      const dirZ = dz / dist;
      const dot = dirX * forwardX + dirZ * forwardZ;
      if (dot < 0.38) return; // Comfortable aiming cone for touch & desktop

      // Score favors targets right in the center crosshair and closer
      const score = dot * 2.2 - dist * 0.42;
      candidates.push({ id, kind, label, sublabel, worldX: wx, worldY: wy, worldZ: wz, locked, distance: dist, score });
    };

    // 1. Pickups & Documents
    for (const p of level.pickups.values()) {
      if (p.collected) continue;
      const itemDef = locale.items[p.itemId];
      const name = itemDef?.name ?? p.itemId;
      consider(
        p.id,
        p.kind,
        p.kind === 'document' ? `${locale.prompts.read}: ${name}` : `${locale.prompts.take}: ${name}`,
        p.worldX,
        p.worldY,
        p.worldZ,
        2.85
      );
    }

    // 2. Doors
    for (const d of level.doors.values()) {
      let label = d.isOpen ? locale.prompts.closeDoor : locale.prompts.openDoor;
      let locked = false;
      if (d.isLocked) {
        locked = true;
        if (d.isExitDoor) {
          label = exitUnlocked ? locale.prompts.exitReady : locale.prompts.exitLocked;
          locked = !exitUnlocked;
        } else if (d.requiresPower && !powerRestored) {
          label = locale.prompts.lockedArchivePower;
        } else if (d.requiresKey && !inventory.hasItem(d.requiresKey)) {
          label = d.id === 'door_admin' ? locale.prompts.lockedAdmin : locale.prompts.lockedArchiveKey;
        } else {
          label = locale.prompts.unlockDoor;
          locked = false;
        }
      } else if (d.isExitDoor && exitUnlocked) {
        label = locale.prompts.exitReady;
      }
      consider(d.id, 'door', label, d.worldX, 1.3, d.worldZ, 2.75, undefined, locked);
    }

    // 3. Hiding Lockers
    for (const l of level.lockers.values()) {
      consider(
        l.id,
        'locker',
        locale.prompts.hide,
        l.interactPos.x,
        l.interactPos.y,
        l.interactPos.z,
        2.3
      );
    }

    // 4. Breaker Panel
    const hasFuse = inventory.hasItem('fuse_main');
    consider(
      'breaker_main',
      'breaker',
      powerRestored
        ? locale.prompts.breakerDone
        : hasFuse
        ? locale.prompts.insertFuse
        : locale.prompts.breakerNeedFuse,
      level.breakerPos.x,
      level.breakerPos.y,
      level.breakerPos.z,
      2.6,
      undefined,
      !powerRestored && !hasFuse
    );

    // 5. Exit Security Keypad
    consider(
      'keypad_exit',
      'keypad',
      exitUnlocked ? locale.prompts.exitReady : locale.prompts.keypadOpen,
      level.keypadPos.x,
      level.keypadPos.y,
      level.keypadPos.z,
      2.5
    );

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    const { score: _s, ...best } = candidates[0];
    return best;
  }
}
