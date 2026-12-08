import { createApp } from "vue";
import BoxWindow from "~/core/box/BoxWindow.vue";

/** Entry of the Pokémon Box window (box.html); nothing of the overlay loads here. */
createApp(BoxWindow).mount("#box");
