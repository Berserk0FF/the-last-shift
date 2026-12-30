import * as THREE from 'three';

export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public yaw = 0; // 0 = looking north (-Z)
  public pitch = 0;

  private currentHeight = 1.66;
  private bobTimer = 0;
  private currentBobY = 0;
  private currentBobX = 0;
  private currentRoll = 0;
  private baseFov = 68;
  private currentFov = 68;
  private shakeIntensity = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.08, 48);
    this.camera.rotation.order = 'YXZ';
  }

  public setAspect(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  public rotate(deltaX: number, deltaY: number, sensitivity: number): void {
    const scale = 0.0024 * sensitivity;
    this.yaw -= deltaX * scale;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - deltaY * scale,
      -Math.PI * 0.44,
      Math.PI * 0.44
    );
  }

  public getForwardXZ(): { x: number; z: number } {
    return {
      x: -Math.sin(this.yaw),
      z: -Math.cos(this.yaw),
    };
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(1.0, this.shakeIntensity + amount);
  }

  public lookAtWorld(px: number, py: number, pz: number, tx: number, ty: number, tz: number): void {
    this.camera.position.set(px, py, pz);
    this.camera.lookAt(tx, ty, tz);
  }

  public update(
    dt: number,
    elapsed: number,
    x: number,
    z: number,
    moveSpeed: number,
    crouching: boolean,
    running: boolean,
    hiding: boolean,
    dangerLevel: number
  ): void {
    const targetHeight = hiding ? 1.56 : crouching ? 1.06 : 1.66;
    this.currentHeight += (targetHeight - this.currentHeight) * Math.min(1, dt * 8.5);

    // Subtle organic head-bob + breathing sway
    if (moveSpeed > 0.25 && !hiding) {
      const freq = running ? 11.2 : crouching ? 5.2 : 7.4;
      this.bobTimer += dt * freq;
      const amp = running ? 0.072 : crouching ? 0.025 : 0.044;
      this.currentBobY = Math.sin(this.bobTimer) * amp;
      this.currentBobX = Math.cos(this.bobTimer * 0.5) * amp * 0.55;
      this.currentRoll = Math.cos(this.bobTimer * 0.5) * (running ? 0.014 : 0.006);
    } else {
      // Natural idle breath sway
      this.currentBobY = THREE.MathUtils.lerp(this.currentBobY, Math.sin(elapsed * 1.4) * 0.012, dt * 4);
      this.currentBobX = THREE.MathUtils.lerp(this.currentBobX, 0, dt * 5);
      this.currentRoll = THREE.MathUtils.lerp(this.currentRoll, 0, dt * 5);
    }

    // Dynamic chase FOV kick
    const targetFov = running ? 73.5 : hiding ? 62 : this.baseFov + dangerLevel * 3.5;
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 5.2);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Proximity dread micro-shake
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.8);
    const dreadShake = dangerLevel > 0.45 ? (dangerLevel - 0.45) * 0.032 : 0;
    const totalShake = this.shakeIntensity * 0.045 + dreadShake;
    const sx = (Math.random() - 0.5) * totalShake;
    const sy = (Math.random() - 0.5) * totalShake;

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    this.camera.position.set(
      x + rightX * this.currentBobX + sx,
      this.currentHeight + this.currentBobY + sy,
      z + rightZ * this.currentBobX
    );

    this.camera.rotation.set(
      this.pitch + sy * 0.35,
      this.yaw + sx * 0.35,
      this.currentRoll
    );
  }
}
