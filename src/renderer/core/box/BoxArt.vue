<template>
    <img v-if="src" class="box-art" :src="src" :alt="species" draggable="false" @error="next" />
    <span v-else class="box-art box-art-missing">?</span>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import { artCandidates } from "./art";

/** Which candidate worked for a species, shared by every picture in the window. */
const found = new Map<string, number>();

/** A species' picture for the Box window (art.ts), trying the next file when one is missing. */
export default defineComponent({
    name: "BoxArt",
    props: { species: { type: String, required: true } },
    data() {
        return { index: found.get(this.species) ?? 0 };
    },
    computed: {
        candidates(): string[] {
            return artCandidates(this.species);
        },
        src(): string | null {
            return this.candidates[this.index] ?? null;
        },
    },
    watch: {
        species(species: string) {
            this.index = found.get(species) ?? 0;
        },
    },
    methods: {
        next() {
            this.index++;
            found.set(this.species, this.index);
        },
    },
});
</script>
