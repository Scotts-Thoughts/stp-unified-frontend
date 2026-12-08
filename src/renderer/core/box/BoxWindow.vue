<template>
    <div class="pc stp-settings-look">
        <header class="pc-toolbar">
            <h1>Pokémon Box</h1>
            <button type="button" class="stp-btn stp-btn-small stp-btn-accent" :disabled="busy" @click="openParty">Import from party</button>
            <button type="button" class="stp-btn stp-btn-small" :disabled="busy" @click="importFiles">Import files…</button>
            <button type="button" class="stp-btn stp-btn-small" :disabled="busy || count === 0" @click="exportAll">Export all boxes…</button>
            <button type="button" class="stp-btn stp-btn-small" :title="state ? state.folder : ''" @click="reveal">Open box folder</button>
            <label class="pc-check" title="When a run is finished (not a test run, not while re-filming), its Pokémon is added to the box at its finishing level, with its moves, EVs and stats.">
                <input type="checkbox" class="stp-switch" :checked="!!state && state.settings.auto_add_finished_runs" @change="setAuto(($event.target as HTMLInputElement).checked)" />
                Add my Pokémon to the box when I finish a run
            </label>
        </header>

        <div v-if="note" class="pc-note" :class="`pc-note-${note.kind}`">
            <span>{{ note.text }}</span>
            <button type="button" class="pc-note-close" aria-label="Close" @click="note = null">×</button>
        </div>

        <main v-if="state" class="pc-main">
            <!-- The selected Pokémon, like the Gen 3 PC's left panel. -->
            <aside class="pc-side">
                <template v-if="selected">
                    <div class="pc-portrait">
                        <box-art :species="selected.species"></box-art>
                        <span v-if="selected.shiny" class="pc-shiny" title="Shiny">★</span>
                    </div>
                    <div class="pc-name">
                        <span class="pc-nick">{{ selected.nickname }}</span>
                        <span v-if="genderSymbol(selected)" class="pc-gender" :class="`pc-gender-${selected.gender}`">{{ genderSymbol(selected) }}</span>
                    </div>
                    <div class="pc-sub">
                        <span>{{ selected.species }}</span>
                        <span>Lv. {{ selected.level }}</span>
                    </div>
                    <div class="pc-details">
                        <dl class="pc-facts">
                            <template v-for="row in facts(selected)" :key="row[0]">
                                <dt>{{ row[0] }}</dt>
                                <dd>{{ row[1] }}</dd>
                            </template>
                        </dl>
                        <table class="pc-stats">
                            <thead>
                                <tr>
                                    <th></th>
                                    <th>{{ selected.dvs ? "DV" : "IV" }}</th>
                                    <th>{{ selected.stat_exp ? "Stat Exp" : "EV" }}</th>
                                    <th>Stat</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="row in statRows(selected)" :key="row.label">
                                    <th>{{ row.label }}</th>
                                    <td>{{ row.gene }}</td>
                                    <td>{{ row.effort }}</td>
                                    <td>{{ row.stat }}</td>
                                </tr>
                            </tbody>
                        </table>
                        <ol class="pc-moves">
                            <li v-for="(move, i) in selected.moves" :key="i">
                                <span>{{ move.name }}</span>
                                <span v-if="move.pp !== null && move.pp !== undefined" class="pc-pp">{{ move.pp }} PP</span>
                            </li>
                            <li v-if="selected.moves.length === 0" class="pc-muted">No moves recorded</li>
                        </ol>
                    </div>
                    <div class="pc-run">
                        <template v-if="isNextRun(selected)">
                            <p class="pc-run-on">{{ selected.nickname }} is loaded as your starter. The overlay's settings show it as "Custom starter loaded" in Gen {{ selected.origin.generation }} games.</p>
                            <button type="button" class="stp-btn" @click="stopRun">Unload this starter</button>
                        </template>
                        <button v-else type="button" class="stp-btn stp-btn-accent" :disabled="busy" @click="startRun(selected)">Start a run with this</button>
                        <label class="pc-run-ot" :title="selected.origin.generation <= 2 ? 'Gen 1-2 keep only the trainer ID: the games store no OT name the overlay can read.' : ''">
                            <input type="checkbox" class="stp-switch" :checked="keepOt(selected)" @change="setKeepOt(selected, ($event.target as HTMLInputElement).checked)" />
                            Keep original trainer<span v-if="selected.origin.ot_name || selected.origin.ot_id != null" class="pc-muted"> ({{ selected.origin.ot_name ?? "ID" }} {{ selected.origin.ot_id ?? "" }})</span>
                        </label>
                    </div>
                    <div class="pc-side-buttons">
                        <button type="button" class="stp-btn" @click="exportOne(selected)">Export…</button>
                        <button type="button" class="stp-btn stp-btn-danger" @click="release(selected)">Release</button>
                    </div>
                </template>
                <div v-else class="pc-empty-side">
                    <p v-if="count === 0">Your box is empty. Use <b>Import from party</b> with a game loaded in Super Shuckie, or <b>Import files…</b> for a Pokémon someone sent you.</p>
                    <p v-else>Click a Pokémon to see its details. Drag one to move it.</p>
                </div>
            </aside>

            <section ref="boxes" class="pc-boxes" :style="{ '--s': scale }">
                <!-- The box itself, drawn as Emerald draws it: its wallpaper (frame and title banner included,
                     160x144 game pixels), the name on the banner, the scroll arrows and 6x5 slots at the game's
                     own positions, all scaled by a whole number (--s) so the pixels stay sharp. -->
                <div class="gba-box" :style="{ backgroundImage: `url(images/gen3/box/wallpaper-${wallpaperFile(box.wallpaper)}.webp)` }">
                    <button type="button" class="gba-arrow gba-arrow-left" style="background-image: url(images/gen3/box/arrow-left.webp)" title="Previous box" @click="go(-1)" @dragover.prevent="dragFlip(-1)"></button>
                    <button type="button" class="gba-arrow gba-arrow-right" style="background-image: url(images/gen3/box/arrow-right.webp)" title="Next box" @click="go(1)" @dragover.prevent="dragFlip(1)"></button>
                    <div class="gba-title">
                        <input
                            v-if="renaming" ref="rename" class="gba-rename" :value="box.name" maxlength="16"
                            @keydown.enter="($event.target as HTMLInputElement).blur()" @keydown.esc="renaming = false"
                            @blur="rename(($event.target as HTMLInputElement).value)"
                        />
                        <span v-else class="gba-title-text" title="Double-click to rename" @dblclick="startRename">{{ box.name }}</span>
                    </div>
                    <div
                        v-for="(id, slot) in box.slots" :key="slot"
                        class="gba-slot"
                        :class="{ 'gba-slot-drop': dropSlot === slot }"
                        :style="slotStyle(slot)"
                        @click="id && select(id)"
                        @mouseenter="hoverSlot = slot" @mouseleave="hoverSlot === slot && (hoverSlot = -1)"
                        @dragover.prevent="dropSlot = slot"
                        @dragleave="dropSlot === slot && (dropSlot = -1)"
                        @drop.prevent="drop(slot)"
                    >
                        <div
                            v-if="id && state.pokemon[id]" class="gba-mon" draggable="true"
                            :title="`${state.pokemon[id].nickname} (${state.pokemon[id].species}) Lv. ${state.pokemon[id].level}`"
                            @dragstart="dragStart(slot, $event)" @dragend="dragEnd"
                        >
                            <box-icon :species="state.pokemon[id].species" :dex="state.pokemon[id].dex" :form="state.pokemon[id].form" :shiny="state.pokemon[id].shiny"></box-icon>
                            <span v-if="state.pokemon[id].shiny" class="gba-shiny">★</span>
                        </div>
                    </div>
                    <!-- Emerald's hand cursor points at the slot under the mouse, else the selected Pokémon. -->
                    <div v-if="cursorSlot >= 0" class="gba-cursor" :class="{ 'gba-cursor-grab': dragFrom >= 0 }" :style="cursorStyle"></div>
                </div>

                <div class="pc-box-foot">
                    <select class="stp-select" :value="boxIndex" @change="boxIndex = Number(($event.target as HTMLSelectElement).value)">
                        <option v-for="(b, i) in state.layout.boxes" :key="i" :value="i">{{ i + 1 }}. {{ b.name }} ({{ filled(b) }}/{{ slots }})</option>
                    </select>
                    <select class="stp-select" :value="box.wallpaper" title="Wallpaper" @change="setWallpaper(Number(($event.target as HTMLSelectElement).value))">
                        <option v-for="(name, i) in wallpaperNames" :key="name" :value="i">Wallpaper: {{ wallpaperName(i) }}</option>
                    </select>
                    <button type="button" class="stp-btn stp-btn-small" @click="addBox">+ New box</button>
                    <span class="pc-muted pc-count">{{ count }} Pokémon in {{ state.layout.boxes.length }} boxes</span>
                </div>
            </section>
        </main>
        <main v-else class="pc-main pc-loading">Loading…</main>

        <!-- Import from party: the party of the game loaded in the overlay. -->
        <div v-if="party" class="pc-modal" @click.self="party = null">
            <div class="pc-modal-card">
                <h2>Import from party</h2>
                <p v-if="party.loading" class="pc-muted">Reading the party…</p>
                <p v-else-if="!party.reply.ok" class="pc-error">{{ party.reply.error }}</p>
                <template v-else>
                    <p class="pc-muted">{{ party.reply.game }}: pick the Pokémon to add to {{ box.name }}.</p>
                    <div class="pc-party">
                        <button
                            v-for="slot in party.reply.party" :key="slot.slot" type="button" class="pc-party-slot"
                            :disabled="!slot.pokemon || busy" @click="slot.pokemon && addFromParty(slot.pokemon)"
                        >
                            <span class="pc-party-num">{{ slot.slot + 1 }}</span>
                            <template v-if="slot.pokemon">
                                <box-icon :species="slot.pokemon.species" :dex="slot.pokemon.dex" :form="slot.pokemon.form" :shiny="slot.pokemon.shiny"></box-icon>
                                <span class="pc-party-name">{{ slot.pokemon.nickname }}<span v-if="slot.pokemon.shiny" class="pc-shiny-inline"> ★</span></span>
                                <span class="pc-muted">{{ slot.pokemon.species }} · Lv. {{ slot.pokemon.level }}</span>
                            </template>
                            <span v-else class="pc-muted pc-party-msg">{{ slot.error === "empty" ? "Empty" : `Can't import: ${slot.error}` }}</span>
                        </button>
                        <p v-if="party.reply.party && party.reply.party.length === 0" class="pc-muted">The party is empty.</p>
                    </div>
                </template>
                <div class="pc-modal-buttons">
                    <button type="button" class="stp-btn stp-btn-small" :disabled="party.loading" @click="openParty">Read again</button>
                    <button type="button" class="stp-btn" @click="party = null">Close</button>
                </div>
            </div>
        </div>
    </div>
</template>

<script lang="ts">
import { defineComponent, nextTick } from "vue";
import { BOX_COLUMNS, BOX_SLOTS, BOX_WALLPAPER_NAMES, type BoxEntry, type BoxImportResult, type BoxPartyReply, type BoxPokemon, type BoxState } from "../../../shared/box";
import BoxArt from "./BoxArt.vue";
import BoxIcon from "./BoxIcon.vue";
import { gen2HiddenPower, gen3HiddenPower } from "../logic/starterIvs";
import "./box.css";

/** Wallpaper names as the game's menu shows them. */
const WALLPAPER_LABELS: Record<string, string> = { polkadot: "Polka-Dot", pokecenter: "Pokécenter" };
/** The box's size in game pixels (one wallpaper) and where Emerald puts the slots and cursor in it. */
const GBA_W = 160;
const GBA_H = 144;
/**
 * Slot centres in the wallpaper: Emerald's 24-pixel columns (icons at x = 100 + 24 * column on screen,
 * the wallpaper at x = 80), and five rows spread over the box's inside (y 29-137 of the wallpaper). The
 * game's own rows are also 24 apart but its 32x32 icons sit low in their sprite; the overlay's full
 * artwork doesn't, so the rows are fitted to the frame instead.
 */
const slotCentre = (slot: number) => ({ x: 20 + 24 * (slot % BOX_COLUMNS), y: 40 + 21.5 * Math.floor(slot / BOX_COLUMNS) });

/**
 * The Pokémon Box window (box.html, opened by main's src/main/box.ts): boxes of 30 drawn like
 * the Gen 3 PC, the selected Pokémon's details on the left, and the import/export buttons.
 * Every change goes through main, which owns the files; `box:changed` reloads the view, so a
 * Pokémon boxed at the end of a run shows up here while the window is open.
 */
export default defineComponent({
    name: "BoxWindow",
    components: { BoxArt, BoxIcon },
    data() {
        return {
            state: null as BoxState | null,
            boxIndex: 0,
            selectedId: null as string | null,
            busy: false,
            keepOtChoice: false,
            renaming: false,
            note: null as { kind: "ok" | "error" | "info"; text: string } | null,
            party: null as { loading: boolean; reply: BoxPartyReply } | null,
            dragFrom: -1,
            dropSlot: -1,
            lastFlip: 0,
            unsubscribe: null as (() => void) | null,
            resize: null as ResizeObserver | null,
            slots: BOX_SLOTS,
            scale: 4,
            hoverSlot: -1,
            wallpaperNames: BOX_WALLPAPER_NAMES,
        };
    },
    computed: {
        box(): BoxEntry {
            const boxes = this.state?.layout.boxes ?? [];
            return boxes[Math.min(this.boxIndex, boxes.length - 1)] ?? { name: "", wallpaper: 0, slots: [] };
        },
        selected(): BoxPokemon | null {
            return (this.selectedId && this.state?.pokemon[this.selectedId]) || null;
        },
        /** The slot Emerald's hand points at: the one under the mouse, else the selected Pokémon's. */
        cursorSlot(): number {
            if (this.dropSlot >= 0) return this.dropSlot;
            if (this.hoverSlot >= 0) return this.hoverSlot;
            return this.selectedId ? this.box.slots.indexOf(this.selectedId) : -1;
        },
        cursorStyle(): Record<string, string> {
            const c = slotCentre(this.cursorSlot);
            // As in pokeemerald `GetCursorPosition`: the hand 12 game pixels above the slot's centre.
            const picture = this.dragFrom >= 0 ? "hand-cursor-grab" : "hand-cursor";
            return {
                left: `calc(${c.x - 16} * var(--s) * 1px)`,
                top: `calc(${c.y - 12 - 16} * var(--s) * 1px)`,
                backgroundImage: `url(images/gen3/box/${picture}.webp)`,
            };
        },
        count(): number {
            return this.state ? Object.keys(this.state.pokemon).length : 0;
        },
    },
    async mounted() {
        this.unsubscribe = window.api.box.onChanged(() => void this.reload());
        await this.reload();
        window.addEventListener("keydown", this.onKey);
        // The box grows in whole-number steps of the game's 160x144, as large as the space allows.
        await nextTick();
        const host = this.$refs.boxes as HTMLElement | undefined;
        if (host) {
            this.resize = new ResizeObserver(() => {
                const width = host.clientWidth;
                const height = host.clientHeight - 44;
                this.scale = Math.max(2, Math.floor(Math.min(width / GBA_W, height / GBA_H)));
            });
            this.resize.observe(host);
        }
    },
    beforeUnmount() {
        this.unsubscribe?.();
        this.resize?.disconnect();
        window.removeEventListener("keydown", this.onKey);
    },
    methods: {
        async reload() {
            this.state = await window.api.box.get();
            if (this.boxIndex >= this.state.layout.boxes.length) this.boxIndex = 0;
            if (this.selectedId && !this.state.pokemon[this.selectedId]) this.selectedId = null;
        },
        onKey(event: KeyboardEvent) {
            if ((event.target as HTMLElement)?.tagName === "INPUT") return;
            if (event.key === "ArrowLeft") this.go(-1);
            else if (event.key === "ArrowRight") this.go(1);
        },
        go(step: number) {
            const total = this.state?.layout.boxes.length ?? 1;
            this.boxIndex = (this.boxIndex + step + total) % total;
            this.renaming = false;
        },
        select(id: string) {
            this.selectedId = id;
        },
        filled(box: BoxEntry): number {
            return box.slots.filter(Boolean).length;
        },
        wallpaperFile(n: number): string {
            return BOX_WALLPAPER_NAMES[n] ?? BOX_WALLPAPER_NAMES[0];
        },
        wallpaperName(n: number): string {
            const name = this.wallpaperFile(n);
            return WALLPAPER_LABELS[name] ?? name.charAt(0).toUpperCase() + name.slice(1);
        },
        setWallpaper(n: number) {
            void window.api.box.setWallpaper(this.boxIndex, n);
        },
        slotStyle(slot: number): Record<string, string> {
            const c = slotCentre(slot);
            return { left: `calc(${c.x - 12} * var(--s) * 1px)`, top: `calc(${c.y - 11} * var(--s) * 1px)` };
        },
        say(kind: "ok" | "error" | "info", text: string) {
            this.note = { kind, text };
        },
        sayImport(result: BoxImportResult, what: string) {
            if (result.cancelled) return;
            const parts: string[] = [];
            if (result.added.length) parts.push(`Added ${result.added.length} ${what}${result.added.length === 1 ? "" : "s"}.`);
            if (result.duplicates.length) parts.push(`Already in the box: ${result.duplicates.join(", ")}.`);
            if (result.failed.length) parts.push(`Couldn't import: ${result.failed.join("; ")}.`);
            if (parts.length === 0) parts.push("Nothing was added.");
            this.say(result.failed.length ? "error" : result.added.length ? "ok" : "info", parts.join(" "));
            const first = result.added[0];
            if (first) {
                this.selectedId = first;
                void this.reload().then(() => this.showBoxOf(first));
            }
        },
        showBoxOf(id: string) {
            const boxes = this.state?.layout.boxes ?? [];
            const index = boxes.findIndex((b) => b.slots.includes(id));
            if (index >= 0) this.boxIndex = index;
        },
        async openParty() {
            this.party = { loading: true, reply: { ok: false } };
            const reply = await window.api.box.party();
            if (this.party) this.party = { loading: false, reply };
        },
        async addFromParty(mon: BoxPokemon) {
            this.busy = true;
            try {
                const result = await window.api.box.add(JSON.parse(JSON.stringify(mon)), this.boxIndex);
                this.party = null;
                this.sayImport(result, "Pokémon");
            } finally {
                this.busy = false;
            }
        },
        async importFiles() {
            this.busy = true;
            try {
                this.sayImport(await window.api.box.importFiles(this.boxIndex), "Pokémon");
            } catch (error) {
                this.say("error", String(error));
            } finally {
                this.busy = false;
            }
        },
        async exportAll() {
            this.busy = true;
            try {
                const path = await window.api.box.exportAll();
                if (path) this.say("ok", `Saved all boxes to ${path}`);
            } catch (error) {
                this.say("error", `Couldn't save the boxes: ${error instanceof Error ? error.message : String(error)}`);
            } finally {
                this.busy = false;
            }
        },
        async exportOne(mon: BoxPokemon) {
            try {
                const path = await window.api.box.exportOne(mon.id);
                if (path) this.say("ok", `Exported ${mon.nickname} to ${path}`);
            } catch (error) {
                this.say("error", `Couldn't export: ${error instanceof Error ? error.message : String(error)}`);
            }
        },
        async release(mon: BoxPokemon) {
            if (await window.api.box.release(mon.id)) this.say("info", `${mon.nickname} was released.`);
        },
        reveal() {
            void window.api.box.reveal();
        },
        isNextRun(mon: BoxPokemon): boolean {
            return this.state?.settings.next_run?.id === mon.id;
        },
        keepOt(mon: BoxPokemon): boolean {
            return this.isNextRun(mon) ? !!this.state?.settings.next_run?.keep_ot : this.keepOtChoice;
        },
        async setKeepOt(mon: BoxPokemon, on: boolean) {
            this.keepOtChoice = on;
            if (this.isNextRun(mon)) await window.api.box.setSettings({ next_run: { id: mon.id, keep_ot: on } });
        },
        async startRun(mon: BoxPokemon) {
            await window.api.box.setSettings({ next_run: { id: mon.id, keep_ot: this.keepOtChoice } });
            this.say("info", `${mon.nickname} is loaded as your starter. With a Gen ${mon.origin.generation} game in the overlay, its starter settings switch to ${mon.nickname} now (look for "Custom starter loaded" there, above Solo Pokemon); otherwise they switch when you load one.`);
        },
        async stopRun() {
            await window.api.box.setSettings({ next_run: null });
            this.say("info", "Unloaded. The overlay's starter settings are back to what they were, for a regular Pokémon of that species.");
        },
        async setAuto(on: boolean) {
            await window.api.box.setSettings({ auto_add_finished_runs: on });
        },
        async addBox() {
            const index = await window.api.box.addBox();
            await this.reload();
            this.boxIndex = index;
        },
        startRename() {
            this.renaming = true;
            void nextTick(() => {
                const input = this.$refs.rename as HTMLInputElement | undefined;
                input?.focus();
                input?.select();
            });
        },
        rename(name: string) {
            if (!this.renaming) return;
            this.renaming = false;
            if (name.trim() && name !== this.box.name) void window.api.box.renameBox(this.boxIndex, name);
        },
        dragStart(slot: number, event: DragEvent) {
            this.dragFrom = slot;
            (this as any).dragBox = this.boxIndex;
            event.dataTransfer?.setData("text/plain", String(slot));
            if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
        },
        dragEnd() {
            this.dragFrom = -1;
            this.dropSlot = -1;
        },
        /** Hovering a dragged Pokémon over an arrow turns the box, as in the game. */
        dragFlip(step: number) {
            if (this.dragFrom < 0 || Date.now() - this.lastFlip < 700) return;
            this.lastFlip = Date.now();
            this.go(step);
        },
        async drop(slot: number) {
            const fromSlot = this.dragFrom;
            const fromBox = (this as any).dragBox as number;
            this.dragEnd();
            if (fromSlot < 0 || (fromBox === this.boxIndex && fromSlot === slot)) return;
            await window.api.box.move({ box: fromBox, slot: fromSlot }, { box: this.boxIndex, slot });
        },
        genderSymbol(mon: BoxPokemon): string {
            return mon.gender === "male" ? "♂" : mon.gender === "female" ? "♀" : "";
        },
        facts(mon: BoxPokemon): [string, string][] {
            const rows: [string, string][] = [];
            const ot = mon.origin.ot_name ?? "?";
            const id = mon.origin.ot_id === null ? "?" : String(mon.origin.ot_id).padStart(5, "0");
            rows.push(["OT", `${ot} (ID ${id})`]);
            rows.push(["From", `${mon.origin.game || "?"} (Gen ${mon.origin.generation})`]);
            if (mon.nature) rows.push(["Nature", mon.nature]);
            if (mon.ability) rows.push(["Ability", mon.ability + (mon.hidden_ability ? " (hidden)" : "")]);
            const hp = mon.dvs ? gen2HiddenPower(mon.dvs) : mon.ivs ? gen3HiddenPower(mon.ivs) : null;
            if (hp) rows.push(["Hidden Power", `${hp.type} ${hp.power}`]);
            if (mon.held_item) rows.push(["Held item", mon.held_item]);
            if (mon.friendship !== null) rows.push(["Friendship", String(mon.friendship)]);
            if (mon.pokerus) rows.push(["Pokérus", mon.pokerus & 0xf ? "Infected" : "Cured"]);
            if (mon.run) rows.push(["Finished a run", `${mon.run.game}, ${shortDate(mon.run.finished_at)}`]);
            rows.push(["Boxed", `${shortDate(mon.added_at)} (${mon.source === "finished-run" ? "end of run" : mon.source === "party" ? "from party" : "from a file"})`]);
            return rows;
        },
        statRows(mon: BoxPokemon): { label: string; gene: string; effort: string; stat: string }[] {
            const show = (v: number | undefined | null) => (v === undefined || v === null ? "–" : String(v));
            const stats = mon.stats ?? {};
            if (mon.dvs) {
                const exp = mon.stat_exp;
                const rows = [
                    { label: "HP", gene: show(mon.dvs.hp), effort: show(exp?.hp), stat: show(stats.hp) },
                    { label: "Attack", gene: show(mon.dvs.atk), effort: show(exp?.atk), stat: show(stats.atk) },
                    { label: "Defense", gene: show(mon.dvs.def), effort: show(exp?.def), stat: show(stats.def) },
                ];
                if (stats.spa !== undefined) {
                    rows.push({ label: "Sp. Atk", gene: show(mon.dvs.spc), effort: show(exp?.spc), stat: show(stats.spa) });
                    rows.push({ label: "Sp. Def", gene: show(mon.dvs.spc), effort: show(exp?.spc), stat: show(stats.spd) });
                } else {
                    rows.push({ label: "Special", gene: show(mon.dvs.spc), effort: show(exp?.spc), stat: show(stats.spc) });
                }
                rows.push({ label: "Speed", gene: show(mon.dvs.spe), effort: show(exp?.spe), stat: show(stats.spe) });
                return rows;
            }
            const iv = mon.ivs;
            const ev = mon.evs;
            return [
                ["HP", "hp"], ["Attack", "atk"], ["Defense", "def"], ["Sp. Atk", "spa"], ["Sp. Def", "spd"], ["Speed", "spe"],
            ].map(([label, key]) => ({
                label,
                gene: show((iv as any)?.[key]),
                effort: show((ev as any)?.[key]),
                stat: show(stats[key]),
            }));
        },
    },
});

function shortDate(iso: string): string {
    const when = new Date(iso);
    return Number.isNaN(when.getTime()) ? iso : when.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
</script>
