<template>
    <button type="button" class="stp-box-btn" title="Pokémon Box: Pokémon from your runs, and files to share" @click="open">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4" />
            <path d="M2 8h4.2M9.8 8H14" stroke="currentColor" stroke-width="1.4" />
            <circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4" />
        </svg>
    </button>
</template>

<script lang="ts">
import { defineComponent } from "vue";
import "./boxButton.css";

/**
 * The Pokémon Box button, in the `.stp-top-buttons` row of the settings panel and the start
 * screen. It opens the Box window (src/main/box.ts), its own window so it never shows on stream.
 */
export default defineComponent({
    name: "BoxButton",
    methods: {
        open() {
            window.api?.box?.openWindow();
        },
    },
});
</script>
