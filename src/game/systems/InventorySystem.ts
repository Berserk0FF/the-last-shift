import type { InventoryItem } from '../types.ts';

export const MAX_UTILITY_SLOTS = 8;

export class InventorySystem {
  private items: InventoryItem[] = [];

  public getAll(): InventoryItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  public getUtilityItems(): InventoryItem[] {
    return this.items.filter((i) => i.category !== 'document' && i.category !== 'story');
  }

  public getDocuments(): InventoryItem[] {
    return this.items.filter((i) => i.category === 'document' || i.category === 'story');
  }

  public getUtilityCount(): number {
    return this.getUtilityItems().length;
  }

  public getDocumentCount(): number {
    return this.getDocuments().length;
  }

  public hasItem(itemId: string): boolean {
    return this.items.some((i) => i.id === itemId && i.quantity > 0);
  }

  public getItem(itemId: string): InventoryItem | undefined {
    return this.items.find((i) => i.id === itemId);
  }

  public addItem(item: InventoryItem): { ok: boolean; reason?: 'full' | 'duplicate' } {
    const isDoc = item.category === 'document' || item.category === 'story';
    if (isDoc) {
      if (this.hasItem(item.id)) return { ok: false, reason: 'duplicate' };
      this.items.push({ ...item, quantity: 1 });
      return { ok: true };
    }

    const existing = this.items.find((i) => i.id === item.id);
    if (existing) {
      existing.quantity += item.quantity;
      return { ok: true };
    }

    if (this.getUtilityCount() >= MAX_UTILITY_SLOTS) {
      return { ok: false, reason: 'full' };
    }

    this.items.push({ ...item });
    return { ok: true };
  }

  public consumeItem(itemId: string): boolean {
    const idx = this.items.findIndex((i) => i.id === itemId);
    if (idx === -1) return false;
    const item = this.items[idx];
    item.quantity -= 1;
    if (item.quantity <= 0) {
      this.items.splice(idx, 1);
    }
    return true;
  }

  public serialize(): InventoryItem[] {
    return this.items.map((i) => ({ ...i }));
  }

  public load(items: InventoryItem[]): void {
    this.items = items.map((i) => ({ ...i }));
  }

  public clear(): void {
    this.items = [];
  }
}
