/**
 * Shares a run's job limit between the companies a caller names.
 *
 * Without it the first board to answer took everything: a 200-job run of
 * Stripe, Ramp and NVIDIA returned 183 Ramp jobs and none from NVIDIA
 * (19 Dec 2026). Each company now gets an equal share first. Jobs past a
 * company's share are held back, and used only if the others can't fill
 * theirs, so a run still returns as many jobs as it would have before.
 */

/** Above this limit jobs are streamed as they are found: holding them back would cost too much memory. */
export const FAIR_SHARE_MAX_JOBS = 1000;

export class FairShare<T> {
  private readonly max: number;
  private readonly share: number;
  private readonly taken = new Map<number, number>();
  private readonly held = new Map<number, T[]>();
  private accepted = 0;
  private heldTotal = 0;

  constructor(max: number, companies: number) {
    this.max = max;
    this.share = Math.ceil(max / Math.max(1, companies));
  }

  /** "take": deliver it now. "hold": kept in reserve. "skip": not needed. */
  offer(company: number, job: T): "take" | "hold" | "skip" {
    if (this.accepted >= this.max) return "skip";
    const mine = this.taken.get(company) ?? 0;
    if (mine < this.share) {
      this.taken.set(company, mine + 1);
      this.accepted++;
      return "take";
    }
    if (this.accepted + this.heldTotal >= this.max) return "skip";
    const list = this.held.get(company) ?? [];
    list.push(job);
    this.held.set(company, list);
    this.heldTotal++;
    return "hold";
  }

  /** How many more of this company's jobs could still be used. 0 means its board can stop. */
  wanted(company: number): number {
    if (this.accepted >= this.max) return 0;
    return Math.max(this.share - (this.taken.get(company) ?? 0), this.max - this.accepted - this.heldTotal, 0);
  }

  /** Once every board is done: held jobs that fill the unused places, one company at a time in turn. */
  topUp(): T[] {
    const out: T[] = [];
    const lists = [...this.held.values()];
    for (let i = 0; this.accepted < this.max && lists.some((l) => i < l.length); i++) {
      for (const l of lists) {
        if (i < l.length && this.accepted < this.max) {
          out.push(l[i]!);
          this.accepted++;
        }
      }
    }
    this.held.clear();
    this.heldTotal = 0;
    return out;
  }
}
