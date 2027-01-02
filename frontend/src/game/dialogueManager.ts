import dialogueData from './npcDialogues.json' with { type: 'json' };

export type NpcType =
  | 'pedestrian'
  | 'shopkeeper'
  | 'street_vendor'
  | 'tea_shop_owner'
  | 'restaurant_owner'
  | 'tourist'
  | 'monk'
  | 'temple_visitor'
  | 'traffic_police'
  | 'bus_driver'
  | 'taxi_driver'
  | 'student'
  | 'child'
  | 'elderly_resident'
  | 'mission_customer'
  | 'delivery_customer'
  | 'hospital_staff'
  | 'market_vendor';

export type DialogueCategory =
  | 'greeting'
  | 'namaste_response'
  | 'angry_driving'
  | 'apology'
  | 'friendly_conversation'
  | 'shop_conversation'
  | 'food_ordering'
  | 'directions'
  | 'landmark_info'
  | 'mission_instruction'
  | 'delivery_conversation'
  | 'cultural'
  | 'environmental'
  | 'goodbye';

export type DialogueTrigger =
  | 'too_fast'
  | 'too_close'
  | 'horn'
  | 'wheelie'
  | 'namaste'
  | 'approach'
  | 'shop_interact'
  | 'temple_interact'
  | 'mission_pickup'
  | 'mission_complete'
  | 'goodbye'
  | 'ambient';

export type NpcResponseOption = {
  key: 'N' | 'E';
  label: string;
  nepaliLabel: string;
  followUpNepali: string;
  followUpEnglish: string;
  followUpEmotion: string;
};

export type NpcDialogueEntry = {
  id: string;
  npcType: NpcType;
  npcIdentity: string;
  category: DialogueCategory;
  trigger: DialogueTrigger;
  emotion: string;
  nepali: string;
  english: string;
  cooldownSec: number;
  responses: NpcResponseOption[];
};

export type ActiveNpcBubble = {
  entryId: string;
  npcKey: string;
  npcType: NpcType;
  npcIdentity: string;
  category: DialogueCategory;
  emotion: string;
  nepali: string;
  english: string;
  worldX?: number;
  worldZ?: number;
  responses: NpcResponseOption[];
  expiresAt: number;
  responded?: boolean;
};

const ENTRIES = dialogueData.entries as NpcDialogueEntry[];

export function getAllDialogueEntries(): readonly NpcDialogueEntry[] {
  return ENTRIES;
}

export class NpcDialogueManager {
  private cooldowns = new Map<string, number>();
  private lastGlobalAt = -Infinity;
  private lastEntryId = '';
  private activeBubble: ActiveNpcBubble | null = null;

  /** Clear state (useful for New Game or tests). */
  reset() {
    this.cooldowns.clear();
    this.lastGlobalAt = -Infinity;
    this.lastEntryId = '';
    this.activeBubble = null;
  }

  getActiveBubble(nowSec: number): ActiveNpcBubble | null {
    if (this.activeBubble && nowSec >= this.activeBubble.expiresAt) {
      this.activeBubble = null;
    }
    return this.activeBubble;
  }

  /**
   * Attempt to trigger a non-overlapping NPC dialogue matching the context.
   * Respects per-entry cooldowns, per-NPC cooldowns, and avoids repeating the same line.
   */
  trigger(params: {
    nowSec: number;
    npcKey: string;
    trigger: DialogueTrigger;
    npcTypes?: NpcType[];
    worldX?: number;
    worldZ?: number;
    durationSec?: number;
    force?: boolean;
  }): ActiveNpcBubble | null {
    const { nowSec, npcKey, trigger, npcTypes, worldX, worldZ, durationSec = 5.5, force = false } = params;

    // Prevent overlapping speech bubbles unless forced (e.g. mission completion or direct apology/namaste)
    const current = this.getActiveBubble(nowSec);
    if (!force && current && nowSec - this.lastGlobalAt < 2.2) return null;

    const npcCooldownUntil = this.cooldowns.get(`npc:${npcKey}`) ?? -Infinity;
    if (!force && nowSec < npcCooldownUntil) return null;

    const candidates = ENTRIES.filter((e) => {
      if (e.trigger !== trigger) return false;
      if (npcTypes && npcTypes.length > 0 && !npcTypes.includes(e.npcType)) return false;
      const entryUntil = this.cooldowns.get(`entry:${e.id}`) ?? -Infinity;
      return force || nowSec >= entryUntil;
    });

    if (candidates.length === 0) return null;

    // Prefer a different entry than the immediately preceding one when multiple match
    const nonRepeating = candidates.filter((e) => e.id !== this.lastEntryId);
    const pool = nonRepeating.length > 0 ? nonRepeating : candidates;
    const chosen = pool[Math.floor(Math.abs(Math.sin(nowSec * 13.7 + npcKey.length * 7.3)) * pool.length) % pool.length];

    this.cooldowns.set(`entry:${chosen.id}`, nowSec + chosen.cooldownSec);
    this.cooldowns.set(`npc:${npcKey}`, nowSec + Math.max(8, chosen.cooldownSec * 0.65));
    this.lastGlobalAt = nowSec;
    this.lastEntryId = chosen.id;

    this.activeBubble = {
      entryId: chosen.id,
      npcKey,
      npcType: chosen.npcType,
      npcIdentity: chosen.npcIdentity,
      category: chosen.category,
      emotion: chosen.emotion,
      nepali: chosen.nepali,
      english: chosen.english,
      worldX,
      worldZ,
      responses: chosen.responses,
      expiresAt: nowSec + durationSec,
      responded: false,
    };
    return this.activeBubble;
  }

  /** Apply a player branching response ('N' for Say Sorry, 'E' for Namaste/Ask/Order). */
  respond(key: 'N' | 'E', nowSec: number): ActiveNpcBubble | null {
    const bubble = this.getActiveBubble(nowSec);
    if (!bubble || bubble.responded) return null;
    const opt = bubble.responses.find((r) => r.key === key);
    if (!opt) return null;

    this.activeBubble = {
      ...bubble,
      category: key === 'N' ? 'apology' : bubble.category,
      emotion: opt.followUpEmotion,
      nepali: opt.followUpNepali,
      english: opt.followUpEnglish,
      responses: [],
      expiresAt: nowSec + 4.2,
      responded: true,
    };
    return this.activeBubble;
  }

  dismiss() {
    this.activeBubble = null;
  }
}

export const npcDialogueManager = new NpcDialogueManager();
