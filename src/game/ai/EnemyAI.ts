import * as THREE from 'three';
import type { EnemyState, NoiseEvent, Vec2 } from '../types.ts';
import type { HospitalLevel } from '../world/HospitalLevel.ts';

export interface EnemyPerceptionInput {
  px: number;
  pz: number;
  flashlightOn: boolean;
  crouching: boolean;
  hiding: boolean;
  powerRestored: boolean;
}

export class EnemyAI {
  public readonly mesh: THREE.Group;
  public x = -11.5;
  public z = -7.5;
  public yaw = 0;
  public state: EnemyState = 'patrol';
  public dangerLevel = 0; // 0..1

  // Articulated rig refs for procedural animations
  private spine!: THREE.Group;
  private headGroup!: THREE.Group;
  private leftArm!: THREE.Group;
  private rightArm!: THREE.Group;
  private leftLeg!: THREE.Group;
  private rightLeg!: THREE.Group;
  private jaw!: THREE.Mesh;

  private path: Vec2[] = [];
  private patrolIndex = 0;
  private lastKnownPos: Vec2 = { x: 0, z: 0 };
  private sawPlayerHide = false;

  private stateTimer = 0;
  private suspicion = 0; // 0..1
  private animPhase = 0;
  private stepTimer = 0;
  private pathRecalcTimer = 0;
  private aggression = 1.0; // increases after power restored / dossier found

  public onStep: ((x: number, z: number, running: boolean) => void) | null = null;
  public onStateChange: ((newState: EnemyState, prevState: EnemyState) => void) | null = null;
  public onCatchPlayer: (() => void) | null = null;

  constructor() {
    this.mesh = this.buildCreatureModel();
    this.mesh.position.set(this.x, 0, this.z);
  }

  private buildCreatureModel(): THREE.Group {
    const root = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({
      color: 0x99958c,
      roughness: 0.72,
      metalness: 0.08,
    });
    const darkSkinMat = new THREE.MeshStandardMaterial({
      color: 0x3b3532,
      roughness: 0.85,
      metalness: 0.05,
    });
    const gownMat = new THREE.MeshStandardMaterial({
      color: 0x4b534c,
      roughness: 0.94,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const socketMat = new THREE.MeshStandardMaterial({
      color: 0x050404,
      roughness: 1.0,
    });
    const eyeGlintMat = new THREE.MeshBasicMaterial({
      color: 0xd9c9a8,
    });

    // Pelvis / legs (~1.05m tall gaunt legs)
    const hipY = 1.08;
    const makeLeg = (xOff: number): THREE.Group => {
      const leg = new THREE.Group();
      leg.position.set(xOff, hipY, 0);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.05, 0.56, 7), skinMat);
      thigh.position.y = -0.28;
      leg.add(thigh);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.036, 0.54, 7), darkSkinMat);
      shin.position.set(0, -0.78, -0.04);
      shin.rotation.x = 0.08;
      leg.add(shin);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.24), darkSkinMat);
      foot.position.set(0, -1.04, 0.06);
      leg.add(foot);
      return leg;
    };

    this.leftLeg = makeLeg(-0.14);
    this.rightLeg = makeLeg(0.14);
    root.add(this.leftLeg, this.rightLeg);

    // Hunched spine + ribcage torso
    this.spine = new THREE.Group();
    this.spine.position.set(0, hipY, 0);
    this.spine.rotation.x = 0.26; // disturbing forward hunch
    root.add(this.spine);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.72, 8), skinMat);
    torso.position.y = 0.36;
    torso.scale.set(1.0, 1.0, 0.72);
    this.spine.add(torso);

    // Ragged patient hospital gown draping over torso & knees
    const gown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 1.18, 9, 1, true), gownMat);
    gown.position.y = 0.1;
    gown.rotation.y = 0.2;
    this.spine.add(gown);

    // Subtle bloodstain patch on gown chest
    const stain = new THREE.Mesh(
      new THREE.PlaneGeometry(0.26, 0.34),
      new THREE.MeshBasicMaterial({ color: 0x3a0f0c, transparent: true, opacity: 0.78 })
    );
    stain.position.set(0.03, 0.28, 0.23);
    this.spine.add(stain);

    // Elongated arms reaching past knees
    const makeArm = (side: -1 | 1): THREE.Group => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.26, 0.64, 0);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.036, 0.56, 6), skinMat);
      upper.position.set(0, -0.26, 0.04);
      upper.rotation.z = side * 0.08;
      arm.add(upper);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.025, 0.58, 6), darkSkinMat);
      fore.position.set(side * 0.03, -0.76, 0.14);
      fore.rotation.x = -0.22;
      arm.add(fore);
      // Long skeletal fingers
      for (let f = -1; f <= 1; f++) {
        const finger = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.17, 0.015), darkSkinMat);
        finger.position.set(side * 0.03 + f * 0.024, -1.08, 0.2);
        finger.rotation.x = -0.35;
        arm.add(finger);
      }
      return arm;
    };

    this.leftArm = makeArm(-1);
    this.rightArm = makeArm(1);
    this.spine.add(this.leftArm, this.rightArm);

    // Deformed elongated neck & skull
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.76, 0.06);
    this.headGroup.rotation.z = 0.16; // uncanny tilt
    this.spine.add(this.headGroup);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.22, 7), skinMat);
    neck.position.set(0, 0.08, 0);
    this.headGroup.add(neck);

    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.165, 10, 10), skinMat);
    skull.scale.set(0.84, 1.18, 0.96);
    skull.position.set(0, 0.28, 0.04);
    this.headGroup.add(skull);

    // Hanging jaw
    this.jaw = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.12), darkSkinMat);
    this.jaw.position.set(0, 0.14, 0.1);
    this.headGroup.add(this.jaw);

    // Deep sunken eye sockets with eerie faint pinpoint glints
    for (const ex of [-0.058, 0.058]) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.04, 7, 7), socketMat);
      socket.position.set(ex, 0.31, 0.17);
      socket.scale.set(1, 0.85, 0.5);
      this.headGroup.add(socket);

      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.011, 5, 5), eyeGlintMat);
      glint.position.set(ex, 0.315, 0.185);
      this.headGroup.add(glint);
    }

    return root;
  }

  public reset(x = -11.5, z = -7.5, yaw = 0): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.state = 'patrol';
    this.path = [];
    this.stateTimer = 0;
    this.suspicion = 0;
    this.dangerLevel = 0;
    this.sawPlayerHide = false;
    this.aggression = 1.0;
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = this.yaw;
  }

  public setAggression(level: number): void {
    this.aggression = Math.max(1.0, level);
  }

  public setState(next: EnemyState): void {
    if (this.state === next) return;
    const prev = this.state;
    this.state = next;
    this.stateTimer = 0;
    this.onStateChange?.(next, prev);
  }

  public hearNoise(event: NoiseEvent, level: HospitalLevel): void {
    const dist = Math.hypot(event.x - this.x, event.z - this.z);
    if (dist > event.radius * this.aggression) return;
    if (this.state === 'chase') {
      // Update chase target if noise is closer or louder
      this.lastKnownPos = { x: event.x, z: event.z };
      return;
    }

    this.lastKnownPos = { x: event.x, z: event.z };
    const start = level.getNearestNavNode(this.x, this.z);
    const goal = level.getNearestNavNode(event.x, event.z);
    this.path = level.findPath(start.id, goal.id);

    if (event.intensity >= 0.8) {
      this.suspicion = Math.max(this.suspicion, 0.72);
      this.setState('investigate');
    } else if (this.state === 'patrol' || this.state === 'return') {
      this.setState('investigate');
    }
  }

  public notifyPlayerEnteredLocker(px: number, pz: number, level: HospitalLevel): void {
    const dist = Math.hypot(px - this.x, pz - this.z);
    const los = level.hasLineOfSight(this.x, this.z, px, pz);
    this.sawPlayerHide = this.state === 'chase' && dist < 8.5 && los;
    if (this.sawPlayerHide) {
      this.lastKnownPos = { x: px, z: pz };
    }
  }

  public update(
    dt: number,
    elapsed: number,
    level: HospitalLevel,
    player: EnemyPerceptionInput,
    active: boolean
  ): void {
    if (!active) {
      this.mesh.position.set(this.x, 0, this.z);
      this.animate(dt, elapsed, 0);
      return;
    }

    this.stateTimer += dt;
    this.pathRecalcTimer -= dt;

    const dxP = player.px - this.x;
    const dzP = player.pz - this.z;
    const distToPlayer = Math.hypot(dxP, dzP);

    // Perception check: distance, facing cone, flashlight, crouch, hiding, line of sight
    const dirX = Math.sin(this.yaw);
    const dirZ = Math.cos(this.yaw);
    const dotToPlayer = distToPlayer > 0.01 ? (dxP * dirX + dzP * dirZ) / distToPlayer : 1;

    const baseSight = player.flashlightOn ? 11.8 : player.crouching ? 4.2 : 6.8;
    const sightRange = (baseSight + (player.powerRestored ? 1.5 : 0)) * (this.state === 'chase' ? 1.25 : 1.0);
    const inFov = dotToPlayer > 0.18 || distToPlayer < 2.2;
    const hasLos = distToPlayer < sightRange && level.hasLineOfSight(this.x, this.z, player.px, player.pz);
    const canSeePlayer = (!player.hiding || this.sawPlayerHide) && inFov && hasLos;

    // Danger level drives heartbeat, music, camera shake & vignette
    const distFactor = Math.max(0, 1 - distToPlayer / 15.5);
    const stateBoost = this.state === 'chase' ? 0.52 : this.state === 'suspicious' || this.state === 'search' ? 0.2 : 0;
    const targetDanger = Math.min(1, distFactor * 0.85 + stateBoost);
    this.dangerLevel += (targetDanger - this.dangerLevel) * Math.min(1, dt * 3.5);

    // Catch check
    const catchRadius = player.hiding && this.sawPlayerHide ? 1.35 : 0.92;
    if ((!player.hiding || this.sawPlayerHide) && distToPlayer < catchRadius && hasLos) {
      this.onCatchPlayer?.();
      return;
    }

    // State machine transitions
    if (canSeePlayer) {
      this.lastKnownPos = { x: player.px, z: player.pz };
      const detectRate = distToPlayer < 4.2 ? 3.5 : player.flashlightOn ? 1.65 : 1.05;
      this.suspicion = Math.min(1, this.suspicion + dt * detectRate);

      if (this.suspicion >= 0.72 || distToPlayer < 3.5) {
        this.setState('chase');
      } else if (this.state === 'patrol' || this.state === 'return') {
        this.setState('suspicious');
      }
    } else {
      this.suspicion = Math.max(0, this.suspicion - dt * 0.35);
    }

    let moveSpeed = 0;

    switch (this.state) {
      case 'patrol': {
        moveSpeed = 1.48 * Math.min(1.2, this.aggression);
        if (this.path.length === 0) {
          this.pickNextPatrolPath(level);
        }
        break;
      }
      case 'suspicious': {
        moveSpeed = 0.0;
        // Turn ominously toward player/last known spot
        const targetYaw = Math.atan2(this.lastKnownPos.x - this.x, this.lastKnownPos.z - this.z);
        this.turnToward(targetYaw, dt * 3.4);
        if (this.stateTimer > 1.7) {
          const start = level.getNearestNavNode(this.x, this.z);
          const goal = level.getNearestNavNode(this.lastKnownPos.x, this.lastKnownPos.z);
          this.path = level.findPath(start.id, goal.id);
          this.setState('investigate');
        }
        break;
      }
      case 'investigate': {
        moveSpeed = 1.95 * Math.min(1.15, this.aggression);
        if (this.path.length === 0 || this.stateTimer > 11) {
          this.setState('search');
        }
        break;
      }
      case 'chase': {
        moveSpeed = 3.52 * Math.min(1.12, this.aggression); // Slightly slower than sprint (4.35) so skilled evasion works!
        if (canSeePlayer && distToPlayer < 7.5) {
          this.path = [{ x: player.px, z: player.pz }];
        } else if (this.pathRecalcTimer <= 0) {
          this.pathRecalcTimer = 0.55;
          const start = level.getNearestNavNode(this.x, this.z);
          const goal = level.getNearestNavNode(this.lastKnownPos.x, this.lastKnownPos.z);
          this.path = level.findPath(start.id, goal.id);
        }

        if (!canSeePlayer && (this.path.length === 0 || this.stateTimer > 8.5)) {
          this.sawPlayerHide = false;
          this.setState('search');
        }
        break;
      }
      case 'search': {
        moveSpeed = 0.9;
        // Sweep head left and right ominously while checking surroundings
        this.yaw += Math.sin(this.stateTimer * 2.1) * dt * 1.4;
        if (this.stateTimer > 5.2) {
          this.setState('return');
        }
        break;
      }
      case 'return': {
        moveSpeed = 1.6;
        if (this.path.length === 0) {
          this.pickNextPatrolPath(level);
          if (this.stateTimer > 1.2) {
            this.setState('patrol');
          }
        }
        break;
      }
    }

    // Follow current path waypoint
    if (this.path.length > 0 && moveSpeed > 0.1) {
      const target = this.path[0];
      const dx = target.x - this.x;
      const dz = target.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.42) {
        this.path.shift();
      } else {
        const vx = dx / d;
        const vz = dz / d;
        this.x += vx * moveSpeed * dt;
        this.z += vz * moveSpeed * dt;
        this.turnToward(Math.atan2(vx, vz), dt * (this.state === 'chase' ? 7.5 : 4.2));
      }
    }

    // Creature opens unlocked doors automatically when passing right next to them
    for (const door of level.doors.values()) {
      if (!door.isLocked && !door.isOpen) {
        if (Math.hypot(door.worldX - this.x, door.worldZ - this.z) < 1.35) {
          door.isOpen = true;
          door.targetAngle = door.openYaw;
        }
      }
    }

    // Clamp to hospital footprint
    this.x = Math.max(-13.2, Math.min(13.2, this.x));
    this.z = Math.max(-11.2, Math.min(9.0, this.z));

    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = this.yaw;

    // 3D footsteps audio event
    if (moveSpeed > 0.5) {
      const isRun = this.state === 'chase';
      this.stepTimer += dt;
      if (this.stepTimer >= (isRun ? 0.34 : 0.66)) {
        this.stepTimer = 0;
        this.onStep?.(this.x, this.z, isRun);
      }
    }

    this.animate(dt, elapsed, moveSpeed);
  }

  private pickNextPatrolPath(level: HospitalLevel): void {
    const ids = level.patrolNodeIds;
    if (ids.length === 0) return;
    // Choose a patrol waypoint somewhat far or next in sequence
    if (this.aggression > 1.15 && Math.random() > 0.45) {
      const eastBias = ['c_e1', 'c_e2', 'exit_n', 'c_center', 'pwr_c'];
      const targetId = eastBias[Math.floor(Math.random() * eastBias.length)];
      const start = level.getNearestNavNode(this.x, this.z);
      this.path = level.findPath(start.id, targetId);
      return;
    }
    this.patrolIndex = (this.patrolIndex + 1 + Math.floor(Math.random() * 3)) % ids.length;
    const goalId = ids[this.patrolIndex];
    const start = level.getNearestNavNode(this.x, this.z);
    this.path = level.findPath(start.id, goalId);
  }

  private turnToward(targetYaw: number, rate: number): void {
    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, rate);
  }

  private animate(dt: number, elapsed: number, speed: number): void {
    const running = this.state === 'chase';
    this.animPhase += dt * (running ? 9.6 : speed > 0.2 ? 4.4 : 1.8);

    const stride = speed > 0.2 ? (running ? 0.62 : 0.36) : 0.04;
    this.leftLeg.rotation.x = Math.sin(this.animPhase) * stride;
    this.rightLeg.rotation.x = -Math.sin(this.animPhase) * stride;

    this.leftArm.rotation.x = -Math.sin(this.animPhase) * stride * 0.7 - (running ? 0.55 : 0.12);
    this.rightArm.rotation.x = Math.sin(this.animPhase) * stride * 0.7 - (running ? 0.55 : 0.12);

    // Eerie twitch & posture hunch
    const twitch = Math.sin(elapsed * 17.3) > 0.92 ? 0.18 : 0;
    this.headGroup.rotation.z = 0.16 + Math.sin(elapsed * 1.6) * 0.06 + twitch;
    this.headGroup.rotation.x = running ? -0.18 : 0.08;
    this.spine.rotation.x = running ? 0.42 : 0.26 + Math.sin(elapsed * 1.4) * 0.03;
    this.jaw.position.y = 0.14 - (running ? 0.045 : Math.abs(Math.sin(elapsed * 1.8)) * 0.018);

    // Slight limping height bob
    this.mesh.position.y = speed > 0.2 ? Math.abs(Math.sin(this.animPhase)) * 0.055 : 0;
  }
}
