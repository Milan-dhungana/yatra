import assert from 'node:assert/strict';
import test from 'node:test';
import { NpcDialogueManager, getAllDialogueEntries } from '../dialogueManager.ts';

test('dialogue dataset covers all 18 NPC types with Nepali and English text', () => {
  const entries = getAllDialogueEntries();
  const expectedTypes = [
    'pedestrian', 'shopkeeper', 'street_vendor', 'tea_shop_owner', 'restaurant_owner',
    'tourist', 'monk', 'temple_visitor', 'traffic_police', 'bus_driver', 'taxi_driver',
    'student', 'child', 'elderly_resident', 'mission_customer', 'delivery_customer',
    'hospital_staff', 'market_vendor',
  ];
  const present = new Set(entries.map((e) => e.npcType));
  for (const t of expectedTypes) {
    assert.ok(present.has(t), `Missing NPC type: ${t}`);
  }
  for (const e of entries) {
    assert.ok(e.nepali.trim().length > 0, `Missing Nepali text for ${e.id}`);
    assert.ok(e.english.trim().length > 0, `Missing English subtitle for ${e.id}`);
    assert.ok(e.cooldownSec > 0, `Invalid cooldown for ${e.id}`);
  }
});

test('angry driving trigger supports Say Sorry (N) branching follow-up', () => {
  const mgr = new NpcDialogueManager();
  const bubble = mgr.trigger({ nowSec: 10, npcKey: 'walker-1', trigger: 'too_fast', npcTypes: ['pedestrian'] });
  assert.ok(bubble);
  assert.equal(bubble.category, 'angry_driving');
  assert.ok(bubble.responses.some((r) => r.key === 'N'));

  const followUp = mgr.respond('N', 11);
  assert.ok(followUp);
  assert.equal(followUp.category, 'apology');
  assert.equal(followUp.responded, true);
  assert.equal(followUp.responses.length, 0);
  assert.ok(followUp.nepali.length > 0 && followUp.english.length > 0);
});

test('cooldowns and non-overlapping bubble guard prevent dialogue spam', () => {
  const mgr = new NpcDialogueManager();
  const first = mgr.trigger({ nowSec: 100, npcKey: 'walker-2', trigger: 'too_close', npcTypes: ['pedestrian'] });
  assert.ok(first);
  // Immediately triggering another NPC within 2.2s is blocked to prevent overlapping bubbles
  const overlap = mgr.trigger({ nowSec: 100.5, npcKey: 'walker-3', trigger: 'horn', npcTypes: ['pedestrian'] });
  assert.equal(overlap, null);
  // Same NPC cannot be re-triggered during its cooldown
  const sameNpc = mgr.trigger({ nowSec: 104, npcKey: 'walker-2', trigger: 'horn', npcTypes: ['pedestrian'] });
  assert.equal(sameNpc, null);
  // After cooldown expires, NPC can react again
  const afterCooldown = mgr.trigger({ nowSec: 120, npcKey: 'walker-2', trigger: 'horn', npcTypes: ['pedestrian'] });
  assert.ok(afterCooldown);
});

test('Namaste, cultural, and mission triggers resolve valid bilingual bubbles', () => {
  const mgr = new NpcDialogueManager();
  const namaste = mgr.trigger({ nowSec: 10, npcKey: 'res-1', trigger: 'namaste', force: true });
  assert.ok(namaste && namaste.category === 'namaste_response');
  const monk = mgr.trigger({ nowSec: 20, npcKey: 'monk-1', trigger: 'temple_interact', npcTypes: ['monk'], force: true });
  assert.ok(monk && monk.category === 'cultural');
  const hosp = mgr.trigger({ nowSec: 30, npcKey: 'hosp-1', trigger: 'mission_complete', npcTypes: ['hospital_staff'], force: true });
  assert.ok(hosp && hosp.npcType === 'hospital_staff');
});
