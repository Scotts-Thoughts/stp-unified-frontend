/**
 * The "Item - <name>" chapter markers for gens 3 and 5 (docs/CRITICAL_ITEM_CHAPTER_MARKER.md): one marker each time
 * the player gains a marked item, however it arrives (ground, hidden, gift, shop, berry tree).
 *
 * What is compared is how many of each item the player owns: the bag plus what the party holds. Gens 3 and 5 used to
 * compare only the item names, so every Rare Candy after the first wrote nothing (known-legacy-bugs.md #195).
 *  - Using, selling, sorting and giving to hold never raise a total. If the two halves of a move land in different
 *    checks, the loss is remembered for MOVE_GRACE_MS and cancels the gain.
 *  - While memory is being reloaded (`settle` unsettled, `loaded()` false, or three or more items moving at once) the
 *    totals are only re-read, and any change keeps the window open.
 *
 * The clock is passed in, so tools/markers/ can run a generation's real wiring over a replay.
 */
import type { MarkerClock, SettleWindow } from "./battleMarkers";

export const MOVE_GRACE_MS = 2000;
const CHECK_DELAY_MS = 100;
const RELOAD_ITEM_COUNT = 3;

export interface ItemGainOptions {
	clock: MarkerClock;
	settle: SettleWindow;
	/** Item name -> copies owned. */
	readTotals: () => Map<string, number>;
	/** False while the party is not in memory. */
	loaded?: () => boolean;
	/** Called once per item per gain, with how many were owned before. */
	onGain: (name: string, before: number) => void;
}

/** Returns the function to call on every change of an item, a quantity or a held item. */
export function watchItemGains(o: ItemGainOptions): () => void {
	let last = o.readTotals();
	let timer: unknown = null;
	const losses = new Map<string, { count: number; at: number }>();

	const check = () => {
		timer = null;
		const now = o.clock.now();
		const current = o.readTotals();
		const before = last;
		last = current;

		const moved: [string, number][] = [];
		for (const name of new Set([...current.keys(), ...before.keys()])) {
			const delta = (current.get(name) ?? 0) - (before.get(name) ?? 0);
			if (delta !== 0) moved.push([name, delta]);
		}
		if (!moved.length) return;
		if (!o.settle.settled || moved.length >= RELOAD_ITEM_COUNT || o.loaded?.() === false) {
			o.settle.kick();
			losses.clear();
			return;
		}
		for (const [name, delta] of moved) {
			const loss = losses.get(name);
			const owed = loss && now - loss.at <= MOVE_GRACE_MS ? loss.count : 0;
			const net = delta - owed;
			if (net < 0) losses.set(name, { count: -net, at: delta < 0 ? now : loss!.at });
			else losses.delete(name);
			if (net > 0) o.onGain(name, before.get(name) ?? 0);
		}
	};

	return () => {
		if (timer) o.clock.clearTimeout(timer);
		timer = o.clock.setTimeout(check, CHECK_DELAY_MS);
	};
}

/** A name list that ignores case, spaces and punctuation: mappers spell "BLACK GLASSES", the games "BLACKGLASSES". */
export function itemNameSet(names: Iterable<string>): { has(name: unknown): boolean } {
	const key = (name: unknown) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
	const keys = new Set([...names].map(key));
	return { has: (name) => keys.has(key(name)) };
}
