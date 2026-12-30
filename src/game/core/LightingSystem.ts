import * as THREE from 'three';
import type { QualityPreset } from '../types.ts';
import type { LightFixtureDef } from '../world/HospitalLevel.ts';

interface ManagedFixture {
  def: LightFixtureDef;
  light: THREE.PointLight;
  bulbMat: THREE.MeshBasicMaterial;
  baseIntensity: number;
  flickerPhase: number;
}

export class LightingSystem {
  public readonly flashlight: THREE.SpotLight;
  public readonly flashlightTarget = new THREE.Object3D();
  public readonly ambientFill: THREE.HemisphereLight;
  public readonly bounceLight: THREE.PointLight;

  private readonly scene: THREE.Scene;
  private readonly managedFixtures: ManagedFixture[] = [];
  private dustPoints: THREE.Points | null = null;
  private powerRestored = false;
  private quality: QualityPreset = 'medium';

  public flashlightOn = true;
  public battery = 100; // 0..100
  private flickerTimer = 0;

  constructor(scene: THREE.Scene, fixtures: LightFixtureDef[]) {
    this.scene = scene;

    // Deep dark horror fog
    scene.fog = new THREE.FogExp2(0x050807, 0.088);
    scene.background = new THREE.Color(0x040606);

    // Minimal cool/dark hemisphere fill so pitch black silhouettes stay barely legible
    this.ambientFill = new THREE.HemisphereLight(0x283631, 0x090b0a, 0.34);
    scene.add(this.ambientFill);

    // Player flashlight
    this.flashlight = new THREE.SpotLight(0xfff1d6, 3.6, 22, Math.PI * 0.24, 0.62, 1.35);
    this.flashlight.castShadow = true;
    this.flashlight.shadow.mapSize.set(1024, 1024);
    this.flashlight.shadow.camera.near = 0.2;
    this.flashlight.shadow.camera.far = 20;
    this.flashlight.shadow.bias = -0.0005;
    scene.add(this.flashlight);
    scene.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    // Subtle soft bounce right in front of camera so nearby walls/items read nicely
    this.bounceLight = new THREE.PointLight(0xdccbb0, 0.52, 4.8, 1.8);
    scene.add(this.bounceLight);

    // Build ceiling/emergency fixtures
    const tubeGeo = new THREE.BoxGeometry(0.95, 0.06, 0.16);
    const bulbGeo = new THREE.SphereGeometry(0.08, 8, 8);

    for (const def of fixtures) {
      const light = new THREE.PointLight(def.color, def.poweredOnly ? 0 : def.intensity, def.distance, 1.55);
      light.position.set(def.x, def.y, def.z);
      scene.add(light);

      const bulbMat = new THREE.MeshBasicMaterial({
        color: def.color,
        transparent: true,
        opacity: def.poweredOnly ? 0.18 : 0.95,
      });
      const mesh = new THREE.Mesh(
        def.kind === 'fluorescent' ? tubeGeo : bulbGeo,
        bulbMat
      );
      mesh.position.set(def.x, def.y + (def.kind === 'fluorescent' ? 0.12 : 0.06), def.z);
      scene.add(mesh);

      this.managedFixtures.push({
        def,
        light,
        bulbMat,
        baseIntensity: def.intensity,
        flickerPhase: Math.random() * 100,
      });
    }

    this.createDustMotes();
  }

  private createDustMotes(): void {
    const count = 260;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 26;
      positions[i * 3 + 1] = 0.25 + Math.random() * 2.9;
      positions[i * 3 + 2] = -11.5 + Math.random() * 21;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xaab5ab,
      size: 0.036,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);
  }

  public applyQuality(quality: QualityPreset, renderer: THREE.WebGLRenderer): void {
    this.quality = quality;
    const dpr = window.devicePixelRatio || 1;
    if (quality === 'low') {
      renderer.setPixelRatio(Math.min(dpr, 1.0));
      renderer.shadowMap.enabled = false;
      this.flashlight.castShadow = false;
      if (this.dustPoints) this.dustPoints.visible = false;
      if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.density = 0.095;
    } else if (quality === 'medium') {
      renderer.setPixelRatio(Math.min(dpr, 1.5));
      renderer.shadowMap.enabled = true;
      this.flashlight.castShadow = true;
      this.flashlight.shadow.mapSize.set(512, 512);
      if (this.dustPoints) this.dustPoints.visible = true;
      if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.density = 0.085;
    } else {
      renderer.setPixelRatio(Math.min(dpr, 2.0));
      renderer.shadowMap.enabled = true;
      this.flashlight.castShadow = true;
      this.flashlight.shadow.mapSize.set(1024, 1024);
      if (this.dustPoints) this.dustPoints.visible = true;
      if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.density = 0.078;
    }
    this.flashlight.shadow.map?.dispose();
    this.flashlight.shadow.map = null;
  }

  public setPowerRestored(restored: boolean): void {
    this.powerRestored = restored;
    this.ambientFill.intensity = restored ? 0.54 : 0.34;
    for (const f of this.managedFixtures) {
      if (f.def.poweredOnly) {
        f.light.intensity = restored ? f.baseIntensity : 0;
        f.bulbMat.opacity = restored ? 0.96 : 0.14;
      }
    }
  }

  public toggleFlashlight(): boolean {
    if (this.battery <= 0.1) {
      this.flashlightOn = false;
      return false;
    }
    this.flashlightOn = !this.flashlightOn;
    return this.flashlightOn;
  }

  public rechargeBattery(amount: number): boolean {
    if (this.battery >= 99) return false;
    this.battery = Math.min(100, this.battery + amount);
    return true;
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    drainBattery: boolean,
    hiding: boolean
  ): void {
    // Sync flashlight to camera with slight handheld offset
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);

    this.flashlight.position
      .copy(camera.position)
      .addScaledVector(right, 0.16)
      .add(new THREE.Vector3(0, -0.1, 0));
    this.flashlightTarget.position
      .copy(camera.position)
      .addScaledVector(forward, 8.0);
    this.flashlightTarget.updateMatrixWorld();

    this.bounceLight.position.copy(camera.position).addScaledVector(forward, 0.65);

    if (drainBattery && this.flashlightOn && !hiding) {
      // ~0.48% per second -> ~3.4 minutes full charge + 3 pickup batteries
      this.battery = Math.max(0, this.battery - dt * 0.48);
      if (this.battery <= 0) {
        this.flashlightOn = false;
      }
    }

    // Flashlight flicker when battery is low (< 22%)
    let flashMult = this.flashlightOn && !hiding ? 1.0 : 0.0;
    if (this.flashlightOn && !hiding && this.battery < 22) {
      this.flickerTimer += dt * (this.battery < 10 ? 18 : 11);
      const wave = Math.sin(this.flickerTimer * 2.1) * Math.sin(this.flickerTimer * 5.7);
      if (wave > 0.62) flashMult = 0.25;
      else if (wave > 0.35) flashMult = 0.65;
    }

    const lowScale = this.battery < 20 ? 0.62 + (this.battery / 20) * 0.38 : 1.0;
    this.flashlight.intensity = 3.7 * flashMult * lowScale;
    this.bounceLight.intensity = hiding ? 0.12 : 0.54 * (flashMult > 0 ? 1 : 0.28);

    // Ceiling fixture flicker
    for (const f of this.managedFixtures) {
      if (f.def.poweredOnly && !this.powerRestored) {
        f.light.intensity = 0;
        continue;
      }
      if (!f.def.flicker) {
        f.light.intensity = f.baseIntensity;
        continue;
      }
      const n =
        Math.sin(elapsed * 7.5 + f.flickerPhase) *
        Math.sin(elapsed * 19.3 + f.flickerPhase * 0.7);
      if (n > 0.78) {
        f.light.intensity = f.baseIntensity * 0.18;
        f.bulbMat.opacity = 0.24;
      } else if (n > 0.52) {
        f.light.intensity = f.baseIntensity * 0.62;
        f.bulbMat.opacity = 0.68;
      } else {
        f.light.intensity = f.baseIntensity;
        f.bulbMat.opacity = 0.96;
      }
    }

    // Subtle floating dust
    if (this.dustPoints && this.dustPoints.visible) {
      this.dustPoints.position.y = Math.sin(elapsed * 0.25) * 0.14;
      this.dustPoints.rotation.y = elapsed * 0.008;
    }
  }

  public getQuality(): QualityPreset {
    return this.quality;
  }
}
