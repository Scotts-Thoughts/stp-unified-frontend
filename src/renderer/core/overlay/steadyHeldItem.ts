/**
 * The held item on the player panel, held steady through a split-second blank (gens 2-6; gen1 has no held items).
 *
 * When a battle ends, each overlay stops reading the battle's copy of the lead and goes back to the party's, and for
 * a moment the reads don't agree. In HeartGold the battle copy's item goes empty one frame before `meta.state` leaves
 * "From Battle" (h-yanmega-line-2-21334.mem.csv, frames 220324-220325), so the panel drew no item for an instant and
 * the item flickered. Gen 5's party item also reads empty for single frames, battle or not.
 *
 * So a change to *no item* is drawn only once it has lasted {@link BLANK_HOLD_MS}; if an item comes back first, the
 * panel never changes. Every other change (an item given or swapped, the first value) is drawn at once, so a new
 * item never shows late (known-legacy-bugs.md #150). An item that really goes (a berry eaten, Knock Off, taken off
 * in the bag) disappears half a second late, which no one sees.
 *
 * Only the drawn text is held: damage maths, markers and readouts keep reading the live value.
 */

export const BLANK_HOLD_MS = 500;

/** No item: null, undefined, or an empty string (gen2's `get_held_item` gives "" for none). */
export function isBlankItem(item: unknown): boolean {
    return item === null || item === undefined || (typeof item === "string" && item.trim() === "");
}

/**
 * Tracks one value and decides what to draw. `draw` is called with each value to show. It uses only setTimeout, so
 * it runs the same under the harness's fake clock and in the offline check (tools/markers/held-item-flicker.ts).
 */
export function createSteadyItem(draw: (item: unknown) => void, holdMs = BLANK_HOLD_MS) {
    let shown: unknown = undefined;
    let started = false;
    let pending: unknown = undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cancel = () => {
        if (timer !== null) { clearTimeout(timer); timer = null; }
    };
    const show = (item: unknown) => {
        cancel();
        shown = item;
        draw(item);
    };
    return {
        update(item: unknown) {
            if (!started) { started = true; show(item); return; }
            if (Object.is(item, shown)) { cancel(); return; }
            if (isBlankItem(item) && !isBlankItem(shown)) {
                pending = item;
                if (timer === null) timer = setTimeout(() => { timer = null; show(pending); }, holdMs);
                return;
            }
            show(item);
        },
        stop: cancel,
    };
}

const stops = new WeakMap<object, () => void>();

/**
 * Options-API mixin: `steady_held_item` is `source(vm)` with blanks held as above. The overlay's template draws
 * `steady_held_item` where it drew the live value. The watcher starts in `beforeMount`, after every `created`
 * (the overlay's own included), so the first render already has the value.
 */
export function steadyHeldItemMixin(source: (vm: any) => unknown, holdMs = BLANK_HOLD_MS) {
    return {
        data() {
            return { steady_held_item: null as unknown };
        },
        beforeMount(this: any) {
            const steady = createSteadyItem((item) => { this.steady_held_item = item; }, holdMs);
            let last: unknown = null;
            const read = () => {
                try { last = source(this); } catch { /* a property not there yet: keep the last value */ }
                return last;
            };
            this.$watch(read, (item: unknown) => steady.update(item), { immediate: true });
            stops.set(this, steady.stop);
        },
        beforeUnmount(this: any) {
            stops.get(this)?.();
            stops.delete(this);
        },
    };
}
