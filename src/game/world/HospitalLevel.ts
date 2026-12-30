import * as THREE from 'three';
import type { AABB, Vec2 } from '../types.ts';
import { createHospitalMaterials, type MaterialSet } from './TextureFactory.ts';

export const WALL_HEIGHT = 3.4;
export const WALL_THICKNESS = 0.28;

export interface DoorEntity {
  id: string;
  pivot: THREE.Group;
  collider: AABB;
  isOpen: boolean;
  isLocked: boolean;
  requiresKey?: string;
  requiresPower?: boolean;
  requiresCode?: boolean;
  isExitDoor?: boolean;
  targetAngle: number;
  currentAngle: number;
  closedYaw: number;
  openYaw: number;
  worldX: number;
  worldZ: number;
  hingeX: number;
  hingeZ: number;
  promptKey: string;
}

export interface LockerEntity {
  id: string;
  group: THREE.Group;
  insidePos: THREE.Vector3;
  insideYaw: number;
  exitPos: THREE.Vector3;
  exitYaw: number;
  interactPos: THREE.Vector3;
}

export interface PickupEntity {
  id: string;
  itemId: string;
  kind: 'pickup' | 'document';
  mesh: THREE.Object3D;
  collected: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  isStory?: boolean;
}

export interface LightFixtureDef {
  id: string;
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  distance: number;
  kind: 'emergency' | 'fluorescent' | 'desk' | 'exit';
  poweredOnly?: boolean;
  flicker?: boolean;
  castShadow?: boolean;
}

export interface NavNode {
  id: string;
  x: number;
  z: number;
  neighbors: string[];
  patrol?: boolean;
}

export interface ZoneDef {
  key: 'reception' | 'corridorWest' | 'corridorMain' | 'corridorEast' | 'admin' | 'infirmary' | 'powerRoom' | 'archive' | 'exitHall';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export class HospitalLevel {
  public readonly group = new THREE.Group();
  public readonly materials: MaterialSet;
  public readonly colliders: AABB[] = [];
  public readonly lightBlockers: THREE.Object3D[] = [];
  public readonly doors = new Map<string, DoorEntity>();
  public readonly lockers = new Map<string, LockerEntity>();
  public readonly pickups = new Map<string, PickupEntity>();
  public readonly fixtures: LightFixtureDef[] = [];
  public readonly navNodes = new Map<string, NavNode>();
  public readonly patrolNodeIds: string[] = [];
  public readonly zones: ZoneDef[] = [];

  public breakerPos = new THREE.Vector3(0, 1.45, -11.65);
  public breakerLedMat!: THREE.MeshStandardMaterial;
  public keypadPos = new THREE.Vector3(13.58, 1.38, 3.85);
  public keypadScreenMat!: THREE.MeshStandardMaterial;
  public wallNotePos = new THREE.Vector3(0, 1.65, -1.8);

  private wallBoxGeo = new THREE.BoxGeometry(1, 1, 1);

  constructor() {
    this.materials = createHospitalMaterials();
    this.defineZones();
    this.buildShell();
    this.buildDoors();
    this.buildProps();
    this.buildLockers();
    this.buildSpecialDevices();
    this.buildPickups();
    this.buildSignageAndDecals();
    this.buildLightFixtureDefs();
    this.buildNavGraph();
  }

  private defineZones(): void {
    this.zones.push(
      { key: 'reception', minX: -5, maxX: 5, minZ: 2, maxZ: 10 },
      { key: 'admin', minX: -14, maxX: -5, minZ: 2, maxZ: 9 },
      { key: 'exitHall', minX: 5, maxX: 14, minZ: 2, maxZ: 9 },
      { key: 'corridorWest', minX: -14, maxX: -4, minZ: -2, maxZ: 2 },
      { key: 'corridorMain', minX: -4, maxX: 4, minZ: -2, maxZ: 2 },
      { key: 'corridorEast', minX: 4, maxX: 14, minZ: -2, maxZ: 2 },
      { key: 'infirmary', minX: -14, maxX: -4, minZ: -12, maxZ: -2 },
      { key: 'powerRoom', minX: -4, maxX: 4, minZ: -12, maxZ: -2 },
      { key: 'archive', minX: 4, maxX: 14, minZ: -12, maxZ: -2 }
    );
  }

  public getZoneKeyAt(x: number, z: number): ZoneDef['key'] {
    for (const zone of this.zones) {
      if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) {
        return zone.key;
      }
    }
    return 'corridorMain';
  }

  private addWall(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    mat: THREE.Material = this.materials.wallPlaster,
    height = WALL_HEIGHT,
    yBase = 0,
    blocksMovement = true,
    blocksLight = true
  ): THREE.Mesh {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const length = Math.hypot(dx, dz);
    const horizontal = Math.abs(dx) >= Math.abs(dz);
    const sx = horizontal ? length : WALL_THICKNESS;
    const sz = horizontal ? WALL_THICKNESS : length;
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;

    const mesh = new THREE.Mesh(this.wallBoxGeo, mat);
    mesh.scale.set(sx, height, sz);
    mesh.position.set(cx, yBase + height / 2, cz);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    if (blocksLight) {
      this.lightBlockers.push(mesh);
    }

    if (blocksMovement) {
      this.colliders.push({
        minX: cx - sx / 2,
        maxX: cx + sx / 2,
        minZ: cz - sz / 2,
        maxZ: cz + sz / 2,
        blocksLight,
      });
    }
    return mesh;
  }

  private addSolidPropBox(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
    collide = true,
    blocksLight = false
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(this.wallBoxGeo, mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    if (collide) {
      this.colliders.push({
        minX: cx - sx / 2,
        maxX: cx + sx / 2,
        minZ: cz - sz / 2,
        maxZ: cz + sz / 2,
        blocksLight,
      });
    }
    return mesh;
  }

  private buildShell(): void {
    // Floors & Ceilings covering bounding rectangle [-14..14] x [-12..10]
    const floorGeo = new THREE.PlaneGeometry(28, 22);
    const floor = new THREE.Mesh(floorGeo, this.materials.floorTile);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -1);
    floor.receiveShadow = true;
    this.group.add(floor);

    const ceilGeo = new THREE.PlaneGeometry(28, 22);
    const ceil = new THREE.Mesh(ceilGeo, this.materials.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, WALL_HEIGHT, -1);
    this.group.add(ceil);

    // Outer perimeter
    this.addWall(-14, -12, 14, -12, this.materials.wallArchive); // Far North
    this.addWall(-14, -12, -14, 9, this.materials.wallPlaster); // Far West
    this.addWall(14, -12, 14, 4.8, this.materials.wallPlaster); // Far East upper
    this.addWall(14, 6.2, 14, 9, this.materials.wallPlaster); // Far East lower (exit doorway Z 4.8..6.2)
    this.addWall(14, 4.8, 14, 6.2, this.materials.wallPlaster, 1.05, 2.35, false, true); // Exit lintel

    // South perimeter of Admin & Exit Hall
    this.addWall(-14, 9, -5, 9, this.materials.wallPlaster);
    this.addWall(5, 9, 14, 9, this.materials.wallPlaster);

    // Reception outer box
    this.addWall(-5, 2, -5, 10, this.materials.wallPlaster);
    this.addWall(5, 2, 5, 10, this.materials.wallPlaster);
    this.addWall(-5, 10, 5, 10, this.materials.wallPlaster); // Entrance shutter wall behind spawn

    // Double steel shutter behind player (visual detail)
    this.addSolidPropBox(0, 1.25, 9.82, 3.4, 2.5, 0.12, this.materials.doorSteel, false);

    // Corridor South wall (Z = 2) with doorways:
    // - Admin door: X in [-10.2, -8.8]
    // - Reception open double arch: X in [-1.6, 1.6]
    // - Exit Hall doorway: X in [8.3, 9.7]
    this.addWall(-14, 2, -10.2, 2);
    this.addWall(-8.8, 2, -1.6, 2);
    this.addWall(-10.2, 2, -8.8, 2, this.materials.wallPlaster, 1.05, 2.35, false, true); // Admin lintel
    this.addWall(-1.6, 2, 1.6, 2, this.materials.wallPlaster, 0.9, 2.5, false, true); // Reception lintel
    this.addWall(1.6, 2, 8.3, 2);
    this.addWall(9.7, 2, 14, 2);
    this.addWall(8.3, 2, 9.7, 2, this.materials.wallPlaster, 1.05, 2.35, false, true); // Exit Hall lintel

    // Corridor North wall (Z = -2) with doorways:
    // - Infirmary door: X in [-9.7, -8.3]
    // - Power Room open arch: X in [-1.6, 1.6]
    // - Archive locked door: X in [8.3, 9.7]
    this.addWall(-14, -2, -9.7, -2, this.materials.wallLowerTile);
    this.addWall(-8.3, -2, -1.6, -2, this.materials.wallLowerTile);
    this.addWall(-9.7, -2, -8.3, -2, this.materials.wallLowerTile, 1.05, 2.35, false, true);
    this.addWall(-1.6, -2, 1.6, -2, this.materials.wallPlaster, 0.9, 2.5, false, true);
    this.addWall(1.6, -2, 8.3, -2, this.materials.wallArchive);
    this.addWall(9.7, -2, 14, -2, this.materials.wallArchive);
    this.addWall(8.3, -2, 9.7, -2, this.materials.wallArchive, 1.05, 2.35, false, true);

    // Wall between Infirmary & Power Room (X = -4) with loop doorway Z in [-8.2, -6.8]
    this.addWall(-4, -12, -4, -8.2, this.materials.wallLowerTile);
    this.addWall(-4, -6.8, -4, -2, this.materials.wallLowerTile);
    this.addWall(-4, -8.2, -4, -6.8, this.materials.wallLowerTile, 1.05, 2.35, false, true);

    // Wall between Power Room & Archive (X = 4) with reinforced glass window Z in [-9.2, -5.2]
    this.addWall(4, -12, 4, -9.2, this.materials.wallArchive);
    this.addWall(4, -5.2, 4, -2, this.materials.wallArchive);
    // Low dado + upper header around glass window (blocks movement, lets sight pass!)
    this.addWall(4, -9.2, 4, -5.2, this.materials.wallArchive, 1.1, 0, true, false);
    this.addWall(4, -9.2, 4, -5.2, this.materials.wallArchive, 1.15, 2.25, false, true);
    const glassPane = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.15, 4.0), this.materials.glass);
    glassPane.position.set(4, 1.675, -7.2);
    this.group.add(glassPane);
    // Steel window mullions
    for (let z = -8.2; z <= -6.2; z += 1.0) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, 0.06), this.materials.rustMetal);
      bar.position.set(4, 1.675, z);
      this.group.add(bar);
    }

    // Ceiling structural ribs in main corridor for visual depth
    for (let x = -12; x <= 12; x += 4) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 4.0), this.materials.rustMetal);
      beam.position.set(x, WALL_HEIGHT - 0.11, 0);
      this.group.add(beam);
    }
  }

  private createDoor(opts: {
    id: string;
    hingeX: number;
    hingeZ: number;
    width: number;
    closedYaw: number;
    openYaw: number;
    mat: THREE.Material;
    isLocked: boolean;
    requiresKey?: string;
    requiresPower?: boolean;
    requiresCode?: boolean;
    isExitDoor?: boolean;
    promptKey: string;
    centerX: number;
    centerZ: number;
    horizontal: boolean;
  }): void {
    const pivot = new THREE.Group();
    pivot.position.set(opts.hingeX, 0, opts.hingeZ);
    pivot.rotation.y = opts.closedYaw;

    const leaf = new THREE.Mesh(new THREE.BoxGeometry(opts.width, 2.34, 0.1), opts.mat);
    leaf.position.set(opts.width / 2, 1.17, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    pivot.add(leaf);

    // Handle both sides
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x8e8672, metalness: 0.78, roughness: 0.35 });
    const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.18), handleMat);
    h1.position.set(opts.width - 0.18, 1.05, 0);
    pivot.add(h1);

    this.group.add(pivot);

    const halfW = opts.horizontal ? opts.width / 2 : 0.16;
    const halfD = opts.horizontal ? 0.16 : opts.width / 2;
    const collider: AABB = {
      id: opts.id,
      minX: opts.centerX - halfW,
      maxX: opts.centerX + halfW,
      minZ: opts.centerZ - halfD,
      maxZ: opts.centerZ + halfD,
      blocksLight: true,
      isDoor: true,
      doorId: opts.id,
    };
    this.colliders.push(collider);

    this.doors.set(opts.id, {
      id: opts.id,
      pivot,
      collider,
      isOpen: false,
      isLocked: opts.isLocked,
      requiresKey: opts.requiresKey,
      requiresPower: opts.requiresPower,
      requiresCode: opts.requiresCode,
      isExitDoor: opts.isExitDoor,
      targetAngle: opts.closedYaw,
      currentAngle: opts.closedYaw,
      closedYaw: opts.closedYaw,
      openYaw: opts.openYaw,
      worldX: opts.centerX,
      worldZ: opts.centerZ,
      hingeX: opts.hingeX,
      hingeZ: opts.hingeZ,
      promptKey: opts.promptKey,
    });
  }

  private buildDoors(): void {
    // 1. Admin Office (locked — requires key_admin)
    this.createDoor({
      id: 'door_admin',
      hingeX: -10.2,
      hingeZ: 2,
      width: 1.4,
      closedYaw: 0,
      openYaw: -Math.PI * 0.52,
      mat: this.materials.doorWood,
      isLocked: true,
      requiresKey: 'key_admin',
      promptKey: 'lockedAdmin',
      centerX: -9.5,
      centerZ: 2,
      horizontal: true,
    });

    // 2. Infirmary South Door (unlocked)
    this.createDoor({
      id: 'door_infirmary',
      hingeX: -9.7,
      hingeZ: -2,
      width: 1.4,
      closedYaw: 0,
      openYaw: Math.PI * 0.52,
      mat: this.materials.doorSteel,
      isLocked: false,
      promptKey: 'openDoor',
      centerX: -9.0,
      centerZ: -2,
      horizontal: true,
    });

    // 3. Infirmary East Loop Door (unlocked)
    this.createDoor({
      id: 'door_infirmary_east',
      hingeX: -4,
      hingeZ: -8.2,
      width: 1.4,
      closedYaw: -Math.PI / 2,
      openYaw: -Math.PI * 0.05,
      mat: this.materials.doorSteel,
      isLocked: false,
      promptKey: 'openDoor',
      centerX: -4,
      centerZ: -7.5,
      horizontal: false,
    });

    // 4. Archive Door (locked — requires power + card_archive)
    this.createDoor({
      id: 'door_archive',
      hingeX: 8.3,
      hingeZ: -2,
      width: 1.4,
      closedYaw: 0,
      openYaw: Math.PI * 0.52,
      mat: this.materials.doorSteel,
      isLocked: true,
      requiresPower: true,
      requiresKey: 'card_archive',
      promptKey: 'lockedArchivePower',
      centerX: 9.0,
      centerZ: -2,
      horizontal: true,
    });

    // 5. Exit Hall Vestibule Door (unlocked)
    this.createDoor({
      id: 'door_exit_hall',
      hingeX: 8.3,
      hingeZ: 2,
      width: 1.4,
      closedYaw: 0,
      openYaw: -Math.PI * 0.52,
      mat: this.materials.doorWood,
      isLocked: false,
      promptKey: 'openDoor',
      centerX: 9.0,
      centerZ: 2,
      horizontal: true,
    });

    // 6. Final Steel Emergency Exit Door (locked — requires keypad code 4719)
    this.createDoor({
      id: 'door_exit',
      hingeX: 14,
      hingeZ: 4.8,
      width: 1.4,
      closedYaw: -Math.PI / 2,
      openYaw: -Math.PI * 0.96,
      mat: this.materials.doorExit,
      isLocked: true,
      requiresCode: true,
      isExitDoor: true,
      promptKey: 'exitLocked',
      centerX: 14,
      centerZ: 5.5,
      horizontal: false,
    });
  }

  private addGurney(x: number, z: number, rotY = 0, tipped = false): void {
    const g = new THREE.Group();
    g.position.set(x, tipped ? 0.36 : 0, z);
    g.rotation.y = rotY;
    if (tipped) g.rotation.z = 0.24;

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 1.9), this.materials.rustMetal);
    frame.position.y = 0.72;
    g.add(frame);

    const matt = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 1.82), this.materials.mattress);
    matt.position.y = 0.82;
    g.add(matt);

    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.34), this.materials.paper);
    pillow.position.set(0, 0.91, -0.66);
    g.add(pillow);

    const legGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6);
    const offsets = [
      [-0.32, -0.82],
      [0.32, -0.82],
      [-0.32, 0.82],
      [0.32, 0.82],
    ];
    for (const [ox, oz] of offsets) {
      const leg = new THREE.Mesh(legGeo, this.materials.rustMetal);
      leg.position.set(ox, 0.35, oz);
      g.add(leg);
    }

    this.group.add(g);
    const spanX = Math.abs(Math.cos(rotY)) * 0.45 + Math.abs(Math.sin(rotY)) * 0.95;
    const spanZ = Math.abs(Math.sin(rotY)) * 0.45 + Math.abs(Math.cos(rotY)) * 0.95;
    this.colliders.push({
      minX: x - spanX,
      maxX: x + spanX,
      minZ: z - spanZ,
      maxZ: z + spanZ,
    });
  }

  private addWheelchair(x: number, z: number, rotY = 0): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const wheelGeo = new THREE.TorusGeometry(0.28, 0.025, 6, 14);
    for (const side of [-0.28, 0.28]) {
      const w = new THREE.Mesh(wheelGeo, this.materials.rustMetal);
      w.position.set(side, 0.28, 0);
      w.rotation.y = Math.PI / 2;
      g.add(w);
    }
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.46), this.materials.mattress);
    seat.position.set(0, 0.48, 0);
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 0.05), this.materials.mattress);
    back.position.set(0, 0.74, -0.22);
    g.add(back);

    this.group.add(g);
    this.colliders.push({ minX: x - 0.38, maxX: x + 0.38, minZ: z - 0.38, maxZ: z + 0.38 });
  }

  private addCart(x: number, z: number, rotY = 0): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.05, 0.56), this.materials.rustMetal);
    top.position.y = 0.88;
    g.add(top);
    const mid = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 0.54), this.materials.rustMetal);
    mid.position.y = 0.42;
    g.add(mid);
    const legGeo = new THREE.BoxGeometry(0.04, 0.88, 0.04);
    for (const [lx, lz] of [[-0.4, -0.24], [0.4, -0.24], [-0.4, 0.24], [0.4, 0.24]]) {
      const l = new THREE.Mesh(legGeo, this.materials.rustMetal);
      l.position.set(lx, 0.44, lz);
      g.add(l);
    }
    this.group.add(g);
    this.colliders.push({ minX: x - 0.48, maxX: x + 0.48, minZ: z - 0.34, maxZ: z + 0.34 });
  }

  private buildProps(): void {
    // --- Reception ---
    // Front reception counter desk
    this.addSolidPropBox(0, 0.52, 5.1, 4.2, 1.04, 0.9, this.materials.deskWood, true);
    // Glass shield frame above counter
    const shield = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.55, 0.05), this.materials.glass);
    shield.position.set(0, 1.32, 4.72);
    this.group.add(shield);
    // Triage rolling cart (holds key_admin)
    this.addCart(-3.75, 3.6, 0.14);
    // Wheelchair & waiting chairs
    this.addWheelchair(2.85, 3.55, -0.7);
    this.addSolidPropBox(3.9, 0.25, 6.7, 0.65, 0.5, 2.2, this.materials.rustMetal, true);
    this.addSolidPropBox(4.15, 0.62, 6.7, 0.12, 0.5, 2.2, this.materials.mattress, false);

    // --- Main Corridors ---
    this.addGurney(-5.8, -1.2, Math.PI / 2 + 0.12, false);
    this.addWheelchair(5.5, 1.25, 2.2);
    this.addGurney(11.8, -0.95, 0.18, true);

    // IV Stand in West Corridor
    const iv = new THREE.Group();
    iv.position.set(-12.2, 0, -1.1);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.9, 6), this.materials.rustMetal);
    pole.position.y = 0.95;
    iv.add(pole);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.05, 6), this.materials.rustMetal);
    base.position.y = 0.03;
    iv.add(base);
    this.group.add(iv);

    // --- Admin Office ---
    this.addSolidPropBox(-10.5, 0.41, 6.3, 2.2, 0.82, 1.0, this.materials.deskWood, true);
    this.addSolidPropBox(-12.8, 0.95, 4.1, 0.72, 1.9, 1.6, this.materials.lockerMetal, true);
    this.addSolidPropBox(-6.6, 0.44, 7.6, 1.2, 0.88, 0.72, this.materials.deskWood, true);
    this.addSolidPropBox(-7.4, 0.95, 2.6, 1.4, 1.9, 0.6, this.materials.rustMetal, true); // Filing shelf

    // --- Infirmary & Pharmacy ---
    this.addGurney(-11.8, -7.8, 0.05, false);
    this.addGurney(-7.3, -6.8, Math.PI * 0.06, false);
    // Pharmacy shelving holding access card & battery
    this.addSolidPropBox(-12.6, 0.95, -9.9, 0.7, 1.9, 2.2, this.materials.rustMetal, true);
    this.addCart(-11.7, -3.9, 0.05);

    // --- Power Room ---
    this.addSolidPropBox(2.4, 0.42, -9.8, 1.3, 0.84, 0.8, this.materials.rustMetal, true);
    this.addSolidPropBox(-2.8, 0.55, -10.8, 1.1, 1.1, 0.8, this.materials.rustMetal, true); // Old generator unit

    // --- Archive / Restricted Wing ---
    // Heavy steel archive shelves creating moody aisles
    this.addSolidPropBox(6.2, 1.05, -5.6, 2.2, 2.1, 0.6, this.materials.rustMetal, true);
    this.addSolidPropBox(11.6, 1.05, -5.6, 2.2, 2.1, 0.6, this.materials.rustMetal, true);
    this.addSolidPropBox(6.0, 0.45, -10.6, 1.4, 0.9, 0.8, this.materials.deskWood, true);
    this.addSolidPropBox(10.8, 0.45, -9.0, 1.8, 0.9, 1.0, this.materials.deskWood, true); // Dossier pedestal desk

    // --- Exit Vestibule ---
    this.addSolidPropBox(11.8, 0.5, 8.1, 1.6, 1.0, 0.65, this.materials.rustMetal, true);
  }

  private addLocker(id: string, x: number, z: number, facingYaw: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = facingYaw;

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.22, 0.68), this.materials.lockerMetal);
    body.position.y = 1.11;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    this.group.add(g);
    this.colliders.push({
      minX: x - 0.52,
      maxX: x + 0.52,
      minZ: z - 0.52,
      maxZ: z + 0.52,
      blocksLight: true,
    });

    const fwdX = Math.sin(facingYaw);
    const fwdZ = Math.cos(facingYaw);

    this.lockers.set(id, {
      id,
      group: g,
      insidePos: new THREE.Vector3(x + fwdX * 0.25, 0, z + fwdZ * 0.25),
      insideYaw: facingYaw + Math.PI, // looking OUT along forward vector!
      exitPos: new THREE.Vector3(x + fwdX * 1.12, 0, z + fwdZ * 1.12),
      exitYaw: facingYaw + Math.PI,
      interactPos: new THREE.Vector3(x + fwdX * 0.5, 1.2, z + fwdZ * 0.5),
    });
  }

  private buildLockers(): void {
    // Facing yaw: 0 faces +Z (south), Math.PI faces -Z (north), Math.PI/2 faces +X (east)
    this.addLocker('locker_1', -6.8, 1.48, Math.PI); // West corridor south wall, facing North
    this.addLocker('locker_2', 6.8, -1.48, 0); // East corridor north wall, facing South
    this.addLocker('locker_3', -4.9, -11.35, 0); // Infirmary north wall, facing South
    this.addLocker('locker_4', 6.1, 7.6, Math.PI); // Exit hall south wall, facing North
  }

  private buildSpecialDevices(): void {
    // Breaker panel on North wall of Power Room (0, 1.45, -11.65)
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 1.12, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x353b3a, roughness: 0.5, metalness: 0.65 })
    );
    panel.position.copy(this.breakerPos);
    this.group.add(panel);

    this.breakerLedMat = new THREE.MeshStandardMaterial({
      color: 0xcc2b22,
      emissive: 0xcc2b22,
      emissiveIntensity: 2.2,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.06), this.breakerLedMat);
    led.position.set(this.breakerPos.x, this.breakerPos.y + 0.32, this.breakerPos.z + 0.12);
    this.group.add(led);

    // Warning stripe on breaker
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.16), this.materials.rustMetal);
    lever.position.set(this.breakerPos.x + 0.22, this.breakerPos.y - 0.1, this.breakerPos.z + 0.16);
    this.group.add(lever);

    // Security Keypad next to Emergency Exit Door (13.78, 1.38, 3.85)
    const kpBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.38, 0.26),
      new THREE.MeshStandardMaterial({ color: 0x222928, metalness: 0.6, roughness: 0.4 })
    );
    kpBody.position.set(13.8, 1.38, 3.85);
    this.group.add(kpBody);

    this.keypadScreenMat = new THREE.MeshStandardMaterial({
      color: 0xd44935,
      emissive: 0xd44935,
      emissiveIntensity: 1.8,
    });
    const kpScreen = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.18), this.keypadScreenMat);
    kpScreen.position.set(13.71, 1.47, 3.85);
    this.group.add(kpScreen);
  }

  private addPickup(
    id: string,
    itemId: string,
    kind: 'pickup' | 'document',
    x: number,
    y: number,
    z: number,
    isStory = false
  ): void {
    const holder = new THREE.Group();
    holder.position.set(x, y, z);

    if (kind === 'document') {
      const sheet = new THREE.Mesh(
        new THREE.BoxGeometry(isStory ? 0.38 : 0.3, 0.025, isStory ? 0.46 : 0.38),
        isStory
          ? new THREE.MeshStandardMaterial({
              color: 0x8f3a2e,
              emissive: 0x421610,
              emissiveIntensity: 0.45,
              roughness: 0.75,
            })
          : this.materials.paper
      );
      sheet.rotation.y = 0.2;
      holder.add(sheet);
    } else if (itemId.startsWith('battery')) {
      const batt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10),
        new THREE.MeshStandardMaterial({
          color: 0xc98a3f,
          emissive: 0x5c3810,
          emissiveIntensity: 0.55,
          metalness: 0.5,
          roughness: 0.35,
        })
      );
      batt.rotation.z = Math.PI / 2;
      holder.add(batt);
    } else if (itemId === 'key_admin') {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.07, 0.016, 6, 12),
        new THREE.MeshStandardMaterial({
          color: 0xd4a84f,
          emissive: 0x6e4f16,
          emissiveIntensity: 0.7,
          metalness: 0.85,
          roughness: 0.25,
        })
      );
      ring.rotation.x = Math.PI / 2;
      holder.add(ring);
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.02, 0.04),
        ring.material as THREE.Material
      );
      blade.position.set(0.12, 0, 0);
      holder.add(blade);
    } else if (itemId === 'fuse_main') {
      const fuse = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.075, 0.28, 12),
        new THREE.MeshStandardMaterial({
          color: 0xdcd6c4,
          emissive: 0x456b58,
          emissiveIntensity: 0.65,
          roughness: 0.35,
          metalness: 0.3,
        })
      );
      fuse.rotation.z = Math.PI / 2;
      holder.add(fuse);
    } else if (itemId === 'card_archive') {
      const card = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.02, 0.16),
        new THREE.MeshStandardMaterial({
          color: 0x7eb2a1,
          emissive: 0x265446,
          emissiveIntensity: 0.85,
          metalness: 0.4,
          roughness: 0.3,
        })
      );
      holder.add(card);
    }

    this.group.add(holder);
    this.pickups.set(id, {
      id,
      itemId,
      kind,
      mesh: holder,
      collected: false,
      worldX: x,
      worldY: y,
      worldZ: z,
      isStory,
    });
  }

  private buildPickups(): void {
    // 1. Reception counter inspection note
    this.addPickup('pickup_doc_reception', 'doc_reception', 'document', 0.45, 1.07, 5.1);
    // 2. Key to Admin Office on Reception triage cart
    this.addPickup('pickup_key_admin', 'key_admin', 'pickup', -3.72, 0.94, 3.6);
    // 3. Fuse inside Admin Office on west cabinet
    this.addPickup('pickup_fuse_main', 'fuse_main', 'pickup', -12.3, 0.98, 4.1);
    // 4. Prontuario #042 on Admin Office desk
    this.addPickup('pickup_doc_admin', 'doc_admin', 'document', -10.5, 0.85, 6.25);
    // 5. Battery #1 on Admin side table
    this.addPickup('pickup_battery_1', 'battery_1', 'pickup', -6.6, 0.95, 7.6);
    // 6. Access Card on Infirmary pharmacy shelf
    this.addPickup('pickup_card_archive', 'card_archive', 'pickup', -12.05, 1.08, -9.9);
    // 7. Nurse note on Infirmary gurney
    this.addPickup('pickup_doc_infirmary', 'doc_infirmary', 'document', -7.3, 0.93, -6.7);
    // 8. Battery #2 on Infirmary rolling cart
    this.addPickup('pickup_battery_2', 'battery_2', 'pickup', -11.7, 0.96, -3.9);
    // 9. Audio tape transcript near Power Room crate
    this.addPickup('pickup_doc_audio', 'doc_audio_log', 'document', 2.35, 0.87, -9.8);
    // 10. Confidential Dossier in Restricted Archive (reveals code 4719!)
    this.addPickup('pickup_doc_lumina', 'doc_lumina', 'document', 10.8, 0.93, -9.0, true);
    // 11. Battery #3 on Archive desk
    this.addPickup('pickup_battery_3', 'battery_3', 'pickup', 6.0, 0.96, -10.6);
  }

  private buildSignageAndDecals(): void {
    const addSign = (
      x: number,
      y: number,
      z: number,
      rotY: number,
      w: number,
      h: number,
      text: string,
      sub = '',
      bg = '#1b2621',
      fg = '#d4dcd1'
    ) => {
      const mat = new THREE.MeshStandardMaterial({
        map: this.materials.createSignTexture(text, sub, bg, fg),
        roughness: 0.65,
        emissive: bg === '#133d28' ? 0x165232 : 0x0b0e0d,
        emissiveIntensity: bg === '#133d28' ? 0.95 : 0.25,
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      this.group.add(m);
    };

    // Main Reception header sign facing player
    addSign(0, 2.75, 2.18, 0, 3.2, 0.82, 'SANTA HELENA', 'RECEPÇÃO — SETOR A');
    // Admin sign
    addSign(-9.5, 2.62, 1.84, Math.PI, 1.6, 0.44, 'ADMINISTRAÇÃO', 'RESTRITO', '#2b241d');
    // Infirmary sign
    addSign(-9.0, 2.62, -1.84, 0, 1.6, 0.44, 'ENFERMARIA', 'FARMÁCIA');
    // Power room sign
    addSign(0, 2.75, -1.84, 0, 1.8, 0.48, 'ENERGIA', 'ALA NORTE', '#36261a', '#e8c48e');
    // Archive sign
    addSign(9.0, 2.62, -1.84, 0, 1.8, 0.46, 'ARQUIVO MÉDICO', 'INTERDITADO', '#3b1916', '#f2bfb9');
    // Glowing Emergency Exit sign
    addSign(13.84, 2.68, 5.5, -Math.PI / 2, 1.35, 0.42, 'SAÍDA', 'EMERGÊNCIA', '#133d28', '#b8f2cf');
    addSign(9.0, 2.62, 1.84, Math.PI, 1.5, 0.42, 'SAÍDA LESTE', '→', '#133d28', '#b8f2cf');

    // Scratched wall warnings
    const noteMat1 = new THREE.MeshBasicMaterial({
      map: this.materials.createWallNoteTexture(['NÃO OLHE', 'PARA TRÁS']),
      transparent: true,
      depthWrite: false,
    });
    const note1 = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), noteMat1);
    note1.position.set(0, 1.65, -1.84);
    this.group.add(note1);

    const noteMat2 = new THREE.MeshBasicMaterial({
      map: this.materials.createWallNoteTexture(['4  7  _  9'], 'rgba(180, 175, 160, 0.58)'),
      transparent: true,
      depthWrite: false,
    });
    const note2 = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8), noteMat2);
    note2.position.set(13.83, 1.75, -8.8);
    note2.rotation.y = -Math.PI / 2;
    this.group.add(note2);

    // Floor stains for atmosphere
    const stainSpots: Array<[number, number, number, string, number]> = [
      [-6.5, -0.2, 2.6, 'rgba(62, 14, 12, 0.48)', 11],
      [9.4, -5.8, 3.0, 'rgba(42, 18, 14, 0.42)', 22],
      [-9.8, -6.5, 2.2, 'rgba(18, 22, 18, 0.55)', 33],
      [1.2, 3.5, 2.4, 'rgba(20, 24, 20, 0.46)', 44],
      [11.2, 5.5, 2.1, 'rgba(58, 12, 12, 0.4)', 55],
    ];
    for (const [sx, sz, size, color, seed] of stainSpots) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.materials.createStainTexture(seed, color),
        transparent: true,
        depthWrite: false,
      });
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
      decal.rotation.x = -Math.PI / 2;
      decal.position.set(sx, 0.015, sz);
      this.group.add(decal);
    }
  }

  private buildLightFixtureDefs(): void {
    this.fixtures.push(
      // Reception dim desk + flickering lobby
      { id: 'rec_desk', x: 0, y: 1.8, z: 5.1, color: 0xffd7a3, intensity: 1.5, distance: 8.5, kind: 'desk', flicker: true },
      { id: 'rec_emg', x: 0, y: 3.18, z: 8.6, color: 0xc93b2e, intensity: 1.1, distance: 9, kind: 'emergency' },
      // Main corridor emergency red lights (always on) + fluorescents (power restored or flickering)
      { id: 'cor_emg_w', x: -9.5, y: 3.15, z: 0, color: 0xcc3024, intensity: 1.6, distance: 11, kind: 'emergency' },
      { id: 'cor_emg_e', x: 9.5, y: 3.15, z: 0, color: 0xcc3024, intensity: 1.6, distance: 11, kind: 'emergency' },
      { id: 'cor_flu_c', x: 0, y: 3.22, z: 0, color: 0xcfe2d8, intensity: 2.3, distance: 12, kind: 'fluorescent', flicker: true },
      { id: 'cor_flu_w', x: -10.0, y: 3.22, z: 0, color: 0xc6ded2, intensity: 2.8, distance: 13, kind: 'fluorescent', poweredOnly: true },
      { id: 'cor_flu_e', x: 10.0, y: 3.22, z: 0, color: 0xc6ded2, intensity: 2.8, distance: 13, kind: 'fluorescent', poweredOnly: true, flicker: true },
      // Admin Office
      { id: 'adm_desk', x: -10.5, y: 2.8, z: 6.0, color: 0xdcc59b, intensity: 1.6, distance: 9.5, kind: 'desk' },
      // Infirmary
      { id: 'inf_emg', x: -9.5, y: 3.18, z: -7.5, color: 0x6ba695, intensity: 1.3, distance: 10, kind: 'fluorescent', flicker: true },
      { id: 'inf_pow', x: -9.5, y: 3.22, z: -9.2, color: 0xd2e4dc, intensity: 2.4, distance: 11, kind: 'fluorescent', poweredOnly: true },
      // Power room
      { id: 'pwr_emg', x: 0, y: 3.1, z: -10.6, color: 0xd98032, intensity: 1.6, distance: 10, kind: 'emergency' },
      { id: 'pwr_flu', x: 0, y: 3.22, z: -5.5, color: 0xd0e6d9, intensity: 2.8, distance: 12, kind: 'fluorescent', poweredOnly: true },
      // Archive (dramatic cold light visible through glass window)
      { id: 'arc_emg', x: 9.0, y: 3.18, z: -7.2, color: 0x7ba5b0, intensity: 1.1, distance: 10, kind: 'fluorescent', flicker: true },
      { id: 'arc_pow', x: 10.5, y: 3.22, z: -8.6, color: 0xcde4eb, intensity: 2.8, distance: 12, kind: 'fluorescent', poweredOnly: true },
      // Exit Hall green emergency glow
      { id: 'exit_glow', x: 13.0, y: 2.55, z: 5.5, color: 0x4ad488, intensity: 2.2, distance: 10, kind: 'exit' }
    );
  }

  private buildNavGraph(): void {
    const add = (id: string, x: number, z: number, neighbors: string[], patrol = false) => {
      this.navNodes.set(id, { id, x, z, neighbors, patrol });
      if (patrol) this.patrolNodeIds.push(id);
    };

    // Main horizontal corridor spine
    add('c_w2', -12.0, 0, ['c_w1'], true);
    add('c_w1', -9.0, 0, ['c_w2', 'c_mid_w', 'inf_s', 'adm_n'], true);
    add('c_mid_w', -4.5, 0, ['c_w1', 'c_center'], true);
    add('c_center', 0, 0, ['c_mid_w', 'c_mid_e', 'rec_n', 'pwr_s'], true);
    add('c_mid_e', 4.5, 0, ['c_center', 'c_e1'], true);
    add('c_e1', 9.0, 0, ['c_mid_e', 'c_e2', 'arc_s', 'exit_n'], true);
    add('c_e2', 12.2, 0, ['c_e1'], true);

    // Reception
    add('rec_n', 0, 3.2, ['c_center', 'rec_s']);
    add('rec_s', 0, 7.2, ['rec_n']);

    // Admin Office
    add('adm_n', -9.5, 3.5, ['c_w1', 'adm_s']);
    add('adm_s', -9.5, 5.2, ['adm_n']);

    // Infirmary & North Loop
    add('inf_s', -9.0, -3.5, ['c_w1', 'inf_mid'], true);
    add('inf_mid', -9.0, -7.5, ['inf_s', 'inf_e', 'inf_w'], true);
    add('inf_w', -10.4, -7.5, ['inf_mid']);
    add('inf_e', -5.6, -7.5, ['inf_mid', 'pwr_w'], true);

    // Power Room
    add('pwr_w', -2.4, -7.5, ['inf_e', 'pwr_c'], true);
    add('pwr_c', 0, -7.5, ['pwr_w', 'pwr_s', 'pwr_n'], true);
    add('pwr_s', 0, -3.5, ['c_center', 'pwr_c'], true);
    add('pwr_n', 0, -10.2, ['pwr_c'], true);

    // Archive
    add('arc_s', 9.0, -3.5, ['c_e1', 'arc_c']);
    add('arc_c', 9.0, -7.6, ['arc_s', 'arc_n']);
    add('arc_n', 9.0, -10.0, ['arc_c']);

    // Exit Vestibule
    add('exit_n', 9.0, 3.6, ['c_e1', 'exit_c'], true);
    add('exit_c', 11.4, 5.5, ['exit_n']);
  }

  public getNearestNavNode(x: number, z: number): NavNode {
    let best: NavNode | null = null;
    let bestD = Infinity;
    for (const node of this.navNodes.values()) {
      const d = Math.hypot(node.x - x, node.z - z);
      if (d < bestD) {
        bestD = d;
        best = node;
      }
    }
    return best!;
  }

  public findPath(startId: string, goalId: string): Vec2[] {
    if (startId === goalId) {
      const n = this.navNodes.get(goalId);
      return n ? [{ x: n.x, z: n.z }] : [];
    }
    const queue: string[] = [startId];
    const cameFrom = new Map<string, string | null>();
    cameFrom.set(startId, null);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr === goalId) break;
      const node = this.navNodes.get(curr);
      if (!node) continue;
      for (const nextId of node.neighbors) {
        if (cameFrom.has(nextId)) continue;
        // Skip locked doors for creature pathing unless unlocked
        if (this.isEdgeBlockedByLockedDoor(curr, nextId)) continue;
        cameFrom.set(nextId, curr);
        queue.push(nextId);
      }
    }

    if (!cameFrom.has(goalId)) return [];
    const path: Vec2[] = [];
    let cur: string | null = goalId;
    while (cur && cur !== startId) {
      const n = this.navNodes.get(cur);
      if (n) path.unshift({ x: n.x, z: n.z });
      cur = cameFrom.get(cur) ?? null;
    }
    return path;
  }

  private isEdgeBlockedByLockedDoor(a: string, b: string): boolean {
    const pair = [a, b].sort().join('|');
    if (pair === 'adm_n|c_w1' && this.doors.get('door_admin')?.isLocked) return true;
    if (pair === 'arc_s|c_e1' && this.doors.get('door_archive')?.isLocked) return true;
    return false;
  }

  public updateDoors(dt: number): void {
    for (const door of this.doors.values()) {
      const diff = door.targetAngle - door.currentAngle;
      if (Math.abs(diff) > 0.002) {
        door.currentAngle += diff * Math.min(1, dt * 6.5);
        door.pivot.rotation.y = door.currentAngle;
      }
    }
  }

  public setPowerVisuals(powerOn: boolean): void {
    const color = powerOn ? 0x45c47a : 0xcc2b22;
    this.breakerLedMat.color.setHex(color);
    this.breakerLedMat.emissive.setHex(color);
  }

  public setExitUnlockedVisuals(unlocked: boolean): void {
    const color = unlocked ? 0x45d488 : 0xd44935;
    this.keypadScreenMat.color.setHex(color);
    this.keypadScreenMat.emissive.setHex(color);
  }

  public hasLineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
    for (const box of this.colliders) {
      if (!box.blocksLight) continue;
      // Ignore open doors
      if (box.isDoor && box.doorId && this.doors.get(box.doorId)?.isOpen) continue;
      if (segmentIntersectsAABB(ax, az, bx, bz, box)) {
        return false;
      }
    }
    return true;
  }
}

export function segmentIntersectsAABB(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  b: AABB
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dz = z2 - z1;

  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (
    clip(-dx, x1 - b.minX) &&
    clip(dx, b.maxX - x1) &&
    clip(-dz, z1 - b.minZ) &&
    clip(dz, b.maxZ - z1)
  ) {
    return t1 >= t0;
  }
  return false;
}
