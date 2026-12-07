import { item } from './items';

export interface Slot { id: number; n: number; d?: number; }   // d = tool durability left

export class Inventory {
  slots: (Slot | null)[] = new Array(36).fill(null);
  sel = 0;
  onChange: (() => void) | null = null;

  held(): Slot | null { return this.slots[this.sel]; }
  heldId(): number { return this.slots[this.sel]?.id ?? 0; }

  add(id: number, n: number): number {
    const def = item(id); if (!def) return n;
    for (const s of this.slots) if (n > 0 && s && s.id === id && s.n < def.stack) { const k = Math.min(n, def.stack - s.n); s.n += k; n -= k; }
    for (let i = 0; i < this.slots.length && n > 0; i++) if (!this.slots[i]) {
      const k = Math.min(n, def.stack);
      this.slots[i] = { id, n: k, d: def.tool ? def.tool.dur : undefined }; n -= k;
    }
    this.onChange?.();
    return n;
  }

  count(id: number): number { let c = 0; for (const s of this.slots) if (s && s.id === id) c += s.n; return c; }

  remove(id: number, n: number): boolean {
    if (this.count(id) < n) return false;
    for (let i = this.slots.length - 1; i >= 0 && n > 0; i--) {
      const s = this.slots[i];
      if (s && s.id === id) { const k = Math.min(n, s.n); s.n -= k; n -= k; if (s.n <= 0) this.slots[i] = null; }
    }
    this.onChange?.();
    return true;
  }

  consumeHeld(n = 1) { const s = this.held(); if (!s) return; s.n -= n; if (s.n <= 0) this.slots[this.sel] = null; this.onChange?.(); }

  /** Wears the held tool; returns true if it broke. */
  wear(): boolean {
    const s = this.held(); if (!s || s.d === undefined) return false;
    s.d--; if (s.d <= 0) { this.slots[this.sel] = null; this.onChange?.(); return true; }
    this.onChange?.(); return false;
  }

  swap(a: number, b: number) { const t = this.slots[a]; this.slots[a] = this.slots[b]; this.slots[b] = t; this.onChange?.(); }

  toJSON() { return this.slots; }
  load(a: (Slot | null)[]) { this.slots = a.slice(0, 36); while (this.slots.length < 36) this.slots.push(null); this.onChange?.(); }
}
