<template>
    <section v-if="status.mon" class="box-run-banner">
        <div class="box-run-head">Custom starter loaded</div>
        <div class="box-run-mon">
            <box-icon class="box-run-icon" :species="status.mon.species" :dex="status.mon.dex" :form="status.mon.form" :shiny="status.mon.shiny"></box-icon>
            <div class="box-run-who">
                <div class="box-run-name">{{ status.mon.nickname }}<span v-if="status.mon.shiny" class="box-run-shiny"> ★</span></div>
                <div class="box-run-sub">{{ status.mon.species }} from {{ status.mon.origin.game || `Gen ${status.mon.origin.generation}` }}</div>
            </div>
        </div>
        <p class="box-run-text">
            The starter you receive becomes {{ status.mon.nickname }}: {{ genes }}{{ status.keepOt ? ", and its original trainer" : "" }}.
            Set Evolution and the rest below as usual.
        </p>
        <button type="button" class="stp-btn box-run-unload" :disabled="busy" @click="unload">Unload: get a regular {{ status.mon.species }}</button>
    </section>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import BoxIcon from "./BoxIcon.vue";
import { boxRunStatus, unloadBoxRun } from "./startRun";

/**
 * The settings panel's "custom starter" card (core/box/startRun.ts): shown above Solo Pokemon while a
 * boxed Pokémon is this game's starter, with the way back to a regular one of that species.
 */
export default defineComponent({
    name: "BoxRunBanner",
    components: { BoxIcon },
    data() {
        return { status: boxRunStatus, busy: false };
    },
    computed: {
        genes(): string {
            const mon = this.status.mon;
            if (!mon) return "";
            return mon.origin.generation <= 2 ? "its DVs (so its shininess and gender) and nickname" : "its IVs, nature, ability, gender, shininess and nickname";
        },
    },
    methods: {
        async unload() {
            this.busy = true;
            try {
                await unloadBoxRun();
            } finally {
                this.busy = false;
            }
        },
    },
});
</script>

<style>
/* Its own card, not a .stp-group: a group's children are laid out as one control per line
   (flex: 1 1 100%), which in a column stretches each of them to the card's full height. */
.stp-settings .box-run-banner {
    position: static;
    display: block;
    flex: 0 0 auto;
    padding: 8px 10px;
    background: var(--stp-card);
    border: 1px solid var(--stp-accent);
    border-radius: var(--stp-radius);
}
.stp-settings .box-run-banner > * { position: static; display: block; margin: 0 0 6px; }
.stp-settings .box-run-banner > :last-child { margin-bottom: 0; }
.stp-settings .box-run-head {
    color: var(--stp-accent);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
}
.stp-settings .box-run-banner > .box-run-mon { display: flex; flex-flow: row nowrap; align-items: center; justify-content: flex-start; gap: 8px; }
.stp-settings .box-run-icon {
    position: static;
    width: 40px;
    height: 40px;
    flex: 0 0 40px;
    object-fit: contain;
    filter: drop-shadow(1px 0 0 #000) drop-shadow(-1px 0 0 #000) drop-shadow(0 1px 0 #000) drop-shadow(0 -1px 0 #000);
}
.stp-settings .box-run-who { flex: 1 1 auto; min-width: 0; text-align: left; }
.stp-settings .box-run-name { font-weight: 700; font-size: 13px; color: var(--stp-text); }
.stp-settings .box-run-shiny { color: #f8d030; }
.stp-settings .box-run-sub { color: var(--stp-muted); font-size: 11px; }
.stp-settings .box-run-text { color: var(--stp-muted); line-height: 1.4; white-space: normal; text-align: left; }
.stp-settings .box-run-banner > .box-run-unload { width: 100%; }
</style>
