<template>
    <img v-if="src" class="box-icon" :src="src" :alt="species" draggable="false" @error="index++" />
    <box-art v-else :species="species"></box-art>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import BoxArt from "./BoxArt.vue";
import { iconCandidates } from "./icon";

/** A Pokémon's small icon (icon.ts), the way Solodex lists them; falls back to the overlay art. */
export default defineComponent({
    name: "BoxIcon",
    components: { BoxArt },
    props: {
        species: { type: String, required: true },
        dex: { type: Number as PropType<number | null>, default: null },
        form: { type: Number as PropType<number | null>, default: null },
        shiny: { type: Boolean, default: false },
    },
    data() {
        return { index: 0 };
    },
    computed: {
        candidates(): string[] {
            return iconCandidates(this.dex, this.form, this.shiny);
        },
        src(): string | null {
            return this.candidates[this.index] ?? null;
        },
    },
    watch: {
        candidates() {
            this.index = 0;
        },
    },
});
</script>
