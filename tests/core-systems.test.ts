import assert from 'node:assert/strict';
import { InventorySystem, MAX_UTILITY_SLOTS } from '../src/game/systems/InventorySystem.ts';
import { MissionSystem } from '../src/game/systems/MissionSystem.ts';
import { SaveSystem, type StorageLike } from '../src/game/core/SaveSystem.ts';
import { ptBR } from '../src/game/i18n/ptBR.ts';
import { segmentIntersectsAABB } from '../src/game/world/HospitalLevel.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

// 1. InventorySystem tests
{
  const inv = new InventorySystem();
  assert.equal(inv.getUtilityCount(), 0);
  assert.equal(inv.addItem(ptBR.items.key_admin).ok, true);
  assert.equal(inv.hasItem('key_admin'), true);

  // Documents do not consume utility slots
  assert.equal(inv.addItem(ptBR.items.doc_reception).ok, true);
  assert.equal(inv.getUtilityCount(), 1);
  assert.equal(inv.getDocumentCount(), 1);

  // Duplicate document rejected
  assert.equal(inv.addItem(ptBR.items.doc_reception).ok, false);

  // Fill up to slot limit
  for (let i = 0; i < MAX_UTILITY_SLOTS - 1; i++) {
    assert.equal(
      inv.addItem({ id: `test_${i}`, name: `Item ${i}`, category: 'key', icon: '🔑', description: 'd', quantity: 1 }).ok,
      true
    );
  }
  assert.equal(
    inv.addItem({ id: 'overflow', name: 'Extra', category: 'key', icon: '🔑', description: 'd', quantity: 1 }).ok,
    false
  );

  assert.equal(inv.consumeItem('key_admin'), true);
  assert.equal(inv.hasItem('key_admin'), false);
  console.log('✓ InventorySystem tests passed');
}

// 2. MissionSystem tests
{
  const ms = new MissionSystem(ptBR.missions);
  assert.equal(ms.getCurrent().id, 'm1_reception');
  const next = ms.complete('m1_reception');
  assert.equal(next?.id, 'm2_admin_key');
  assert.equal(ms.complete('m1_reception'), null); // already completed

  const completedIds = ms.getCompletedIds();
  assert.deepEqual(completedIds, ['m1_reception']);

  const ms2 = new MissionSystem(ptBR.missions);
  ms2.load(ms.getIndex(), completedIds);
  assert.equal(ms2.getCurrent().id, 'm2_admin_key');
  console.log('✓ MissionSystem tests passed');
}

// 3. SaveSystem tests
{
  const store = createMemoryStorage();
  const saver = new SaveSystem(store);
  assert.equal(saver.hasSave(), false);

  const ok = saver.saveGame({
    version: 1,
    timestamp: Date.now(),
    chapter: 1,
    chapterName: 'Capítulo I',
    playTimeSeconds: 120,
    player: { x: 1, y: 0, z: 2, yaw: 0.5, pitch: 0, crouching: false, flashlightOn: true, battery: 72 },
    enemy: { x: -5, z: -4, yaw: 0, state: 'patrol' },
    world: {
      powerRestored: true,
      unlockedDoors: ['door_admin'],
      openDoors: ['door_admin'],
      collectedIds: ['pickup_key_admin'],
      readDocuments: ['doc_reception'],
      visitedZones: ['reception'],
      checkpointId: 'power_restored',
      exitUnlocked: false,
    },
    inventory: [ptBR.items.doc_reception],
    missionIndex: 2,
    completedMissions: ['m1_reception', 'm2_admin_key'],
    encounters: 1,
  });
  assert.equal(ok, true);
  assert.equal(saver.hasSave(), true);

  const loaded = saver.loadGame();
  assert.ok(loaded);
  assert.equal(loaded.world.powerRestored, true);
  assert.equal(loaded.player.battery, 72);
  assert.equal(loaded.missionIndex, 2);

  saver.clearSave();
  assert.equal(saver.hasSave(), false);

  saver.saveSettings({ ...saver.loadSettings(), quality: 'high', sensitivity: 1.4 });
  const loadedSet = saver.loadSettings();
  assert.equal(loadedSet.quality, 'high');
  assert.equal(loadedSet.sensitivity, 1.4);
  console.log('✓ SaveSystem tests passed');
}

// 4. Segment-AABB line of sight geometry test
{
  const wall = { minX: -2, maxX: 2, minZ: -0.2, maxZ: 0.2 };
  assert.equal(segmentIntersectsAABB(0, -4, 0, 4, wall), true);
  assert.equal(segmentIntersectsAABB(5, -4, 5, 4, wall), false);
  assert.equal(segmentIntersectsAABB(-4, 0, 4, 0, wall), true);
  assert.equal(segmentIntersectsAABB(-4, 2, 4, 2, wall), false);
  console.log('✓ Line-of-sight geometry tests passed');
}

console.log('All core unit tests passed.');
