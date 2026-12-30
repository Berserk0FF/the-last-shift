import type { AABB, NoiseEvent } from '../types.ts';
import type { HospitalLevel, LockerEntity } from '../world/HospitalLevel.ts';
import { CameraController } from './CameraController.ts';

export class PlayerController {
  public x = 0;
  public z = 8.2;
  public readonly radius = 0.36;

  public crouching = false;
  public running = false;
  public hiding = false;
  public activeLocker: LockerEntity | null = null;
  public stamina = 100; // 0..100
  public currentSpeed = 0;

  public readonly cameraCtrl: CameraController;

  // Input state
  private keys = new Set<string>();
  public touchMoveX = 0; // -1..1
  public touchMoveY = 0; // -1..1 (negative = forward)
  public touchRun = false;

  private stepTimer = 0;
  private wasExhausted = false;

  public onFootstep: ((running: boolean, crouching: boolean, noise: NoiseEvent) => void) | null = null;

  constructor(cameraCtrl: CameraController) {
    this.cameraCtrl = cameraCtrl;
  }

  public setKey(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  public clearInputs(): void {
    this.keys.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchRun = false;
  }

  public toggleCrouch(): void {
    if (this.hiding) return;
    this.crouching = !this.crouching;
  }

  public enterLocker(locker: LockerEntity): void {
    this.hiding = true;
    this.activeLocker = locker;
    this.crouching = false;
    this.running = false;
    this.x = locker.insidePos.x;
    this.z = locker.insidePos.z;
    this.cameraCtrl.yaw = locker.insideYaw;
    this.cameraCtrl.pitch = 0;
  }

  public exitLocker(): void {
    if (!this.activeLocker) return;
    this.x = this.activeLocker.exitPos.x;
    this.z = this.activeLocker.exitPos.z;
    this.cameraCtrl.yaw = this.activeLocker.exitYaw;
    this.activeLocker = null;
    this.hiding = false;
  }

  public reset(x = 0, z = 8.2, yaw = 0, pitch = 0): void {
    this.x = x;
    this.z = z;
    this.cameraCtrl.yaw = yaw;
    this.cameraCtrl.pitch = pitch;
    this.crouching = false;
    this.running = false;
    this.hiding = false;
    this.activeLocker = null;
    this.stamina = 100;
    this.wasExhausted = false;
    this.clearInputs();
  }

  public update(
    dt: number,
    elapsed: number,
    level: HospitalLevel,
    dangerLevel: number,
    canMove: boolean
  ): void {
    if (!canMove || this.hiding) {
      this.currentSpeed = 0;
      this.running = false;
      this.stamina = Math.min(100, this.stamina + dt * 16);
      this.cameraCtrl.update(dt, elapsed, this.x, this.z, 0, this.crouching, false, this.hiding, dangerLevel);
      return;
    }

    // Gather keyboard + touch + gamepad input
    let ix = this.touchMoveX;
    let iz = this.touchMoveY;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;

    // Optional Bluetooth Gamepad support (guarded for sandboxed iframes)
    try {
      const gamepads = navigator.getGamepads?.();
      if (gamepads && gamepads[0]) {
        const gp = gamepads[0];
        const gx = Math.abs(gp.axes[0] ?? 0) > 0.16 ? gp.axes[0] : 0;
        const gy = Math.abs(gp.axes[1] ?? 0) > 0.16 ? gp.axes[1] : 0;
        ix += gx;
        iz += gy;
        const rx = Math.abs(gp.axes[2] ?? 0) > 0.16 ? gp.axes[2] : 0;
        const ry = Math.abs(gp.axes[3] ?? 0) > 0.16 ? gp.axes[3] : 0;
        if (rx || ry) {
          this.cameraCtrl.rotate(rx * 12, ry * 12, 1.0);
        }
      }
    } catch {
      // Blocked by iframe permissions policy
    }

    const mag = Math.hypot(ix, iz);
    if (mag > 1) {
      ix /= mag;
      iz /= mag;
    }

    const wantsRun =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchRun) &&
      mag > 0.15 &&
      !this.crouching;

    if (wantsRun && !this.wasExhausted && this.stamina > 2) {
      this.running = true;
      this.stamina = Math.max(0, this.stamina - dt * 22);
      if (this.stamina <= 0) this.wasExhausted = true;
    } else {
      this.running = false;
      this.stamina = Math.min(100, this.stamina + dt * (mag > 0.1 ? 10 : 18));
      if (this.stamina > 28) this.wasExhausted = false;
    }

    const speed = this.running ? 4.35 : this.crouching ? 1.5 : 2.65;

    // Transform local move into world XZ
    const forward = this.cameraCtrl.getForwardXZ();
    const rightX = -forward.z;
    const rightZ = forward.x;

    const moveX = (forward.x * -iz + rightX * ix) * speed;
    const moveZ = (forward.z * -iz + rightZ * ix) * speed;

    this.currentSpeed = Math.hypot(moveX, moveZ);

    // Axis-separated circle vs AABB resolution for smooth wall sliding
    this.x += moveX * dt;
    this.resolveCollisions(level);
    this.z += moveZ * dt;
    this.resolveCollisions(level);

    // Footsteps & AI noise emission
    if (this.currentSpeed > 0.4) {
      const interval = this.running ? 0.31 : this.crouching ? 0.68 : 0.48;
      this.stepTimer += dt;
      if (this.stepTimer >= interval) {
        this.stepTimer = 0;
        this.onFootstep?.(this.running, this.crouching, {
          x: this.x,
          z: this.z,
          radius: this.running ? 13.5 : this.crouching ? 2.2 : 5.8,
          intensity: this.running ? 0.95 : this.crouching ? 0.12 : 0.35,
          source: this.running ? 'run' : 'footstep',
        });
      }
    } else {
      this.stepTimer = 0.2;
    }

    this.cameraCtrl.update(
      dt,
      elapsed,
      this.x,
      this.z,
      this.currentSpeed,
      this.crouching,
      this.running,
      this.hiding,
      dangerLevel
    );
  }

  private resolveCollisions(level: HospitalLevel): void {
    for (const box of level.colliders) {
      if (box.isDoor && box.doorId && level.doors.get(box.doorId)?.isOpen) continue;
      this.pushOutOfBox(box);
    }
    // Keep strictly inside outer hospital walls
    this.x = Math.max(-13.45, Math.min(13.45, this.x));
    this.z = Math.max(-11.45, Math.min(9.45, this.z));
  }

  private pushOutOfBox(b: AABB): void {
    const closestX = Math.max(b.minX, Math.min(this.x, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(this.z, b.maxZ));
    const dx = this.x - closestX;
    const dz = this.z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < this.radius * this.radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const push = this.radius - dist;
        this.x += (dx / dist) * push;
        this.z += (dz / dist) * push;
      } else {
        // Inside box center fallback
        const leftPen = Math.abs(this.x - b.minX);
        const rightPen = Math.abs(b.maxX - this.x);
        const topPen = Math.abs(this.z - b.minZ);
        const botPen = Math.abs(b.maxZ - this.z);
        const m = Math.min(leftPen, rightPen, topPen, botPen);
        if (m === leftPen) this.x = b.minX - this.radius;
        else if (m === rightPen) this.x = b.maxX + this.radius;
        else if (m === topPen) this.z = b.minZ - this.radius;
        else this.z = b.maxZ + this.radius;
      }
    }
  }
}
