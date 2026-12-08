/**
 * gen3's "Item - <name>" chapter markers: which items count, and where Emerald and FireRed/LeafGreen keep them. The
 * counting is core/logic/itemMarkers.ts. The overlay calls this from `mounted`; tools/markers/ runs the same function
 * over a replay's memory.
 */
import { realClock, SettleWindow, type MarkerClock } from "~/core/logic/battleMarkers";
import { itemNameSet, watchItemGains } from "~/core/logic/itemMarkers";
import { g3tmhmMapping } from "./data/g3tmhmmapping.js";

/** Items that get "Item" and "Held Item" markers. Spacing and punctuation don't matter (`itemNameSet`). */
const CRITICAL_ITEMS = itemNameSet([
	// Vitamins and Rare Candy
	"HP UP", "PROTEIN", "IRON", "CARBOS", "CALCIUM", "ZINC", "PP UP", "PP MAX", "RARE CANDY",
	// Type boosters
	"BLACK BELT", "BLACK GLASSES", "CHARCOAL", "DRAGON FANG", "HARD STONE", "MAGNET", "METAL COAT", "MIRACLE SEED",
	"MYSTIC WATER", "NEVERMELTICE", "POISON BARB", "SHARP BEAK", "SILK SCARF", "SILVER POWDER", "SOFT SAND",
	"SPELL TAG", "TWISTED SPOON", "SEA INCENSE", "LAX INCENSE",
	// Battle held items
	"BRIGHT POWDER", "CHOICE BAND", "FOCUS BAND", "KINGS ROCK", "LEFTOVERS", "LIGHT BALL", "LUCKY EGG", "LUCKY PUNCH",
	"MACHO BRACE", "METAL POWDER", "QUICK CLAW", "SCOPE LENS", "SHELL BELL", "SOUL DEW", "STICK", "THICK CLUB",
	"WHITE HERB", "MENTAL HERB",
	// Berries with a battle effect
	"CHERI BERRY", "CHESTO BERRY", "PECHA BERRY", "RAWST BERRY", "ASPEAR BERRY", "LEPPA BERRY", "ORAN BERRY",
	"PERSIM BERRY", "LUM BERRY", "SITRUS BERRY", "FIGY BERRY", "WIKI BERRY", "MAGO BERRY", "AGUAV BERRY",
	"IAPAPA BERRY", "LIECHI BERRY", "GANLON BERRY", "SALAC BERRY", "PETAYA BERRY", "APICOT BERRY", "LANSAT BERRY",
	"STARF BERRY", "ENIGMA BERRY",
]);
export const isCriticalGen3Item = (name: unknown): boolean => CRITICAL_ITEMS.has(name);

const POCKETS = ["items", "berries", "tmhm"];
const isTmHm = (name: string) => /^[TH]M\d{2}$/.test(name);

export interface Gen3ItemMarkerContext {
	/** `game.properties`: nodes with `.value` and `.change((newProp, oldProp) => …)`. */
	props: any;
	send: (marker: string) => void;
	/** The overlay's spelling of a mapper name ("RARE CANDY" -> "Rare Candy"). */
	display?: (name: string) => string;
	clock?: MarkerClock;
}

export function wireGen3ItemMarkers({ props: P, send, display = (name) => name, clock = realClock }: Gen3ItemMarkerContext) {
	const party = [0, 1, 2, 3, 4, 5];

	const readTotals = () => {
		const totals = new Map<string, number>();
		const add = (name: unknown, count: number) => {
			if (name == null || name === "" || count <= 0) return;
			totals.set(String(name), (totals.get(String(name)) ?? 0) + count);
		};
		for (const pocket of POCKETS) {
			const slots = P.player?.bag?.[pocket];
			for (const k of Object.keys(slots ?? {})) add(slots[k]?.item?.value, slots[k]?.quantity?.value ?? 1);
		}
		for (const i of party) add(P.player?.team?.[i]?.itemHeld?.value, 1);
		return totals;
	};

	// A reset or replay load empties the party and the bag, and the save reloads them: the lead's personality value
	// goes to 0 and back. A lead that was already in the party is only a reorder, which moves no totals.
	const settle = new SettleWindow(clock, 2000);
	const personality = (i: number) => P.player?.team?.[i]?.personalityValue?.value;
	let known = new Set(party.map(personality));
	P.player?.team?.[0]?.personalityValue?.change?.((newProp: any) => {
		if (!newProp?.value || !known.has(newProp.value)) settle.kick();
	});
	for (const i of party) {
		P.player?.team?.[i]?.personalityValue?.change?.((newProp: any) => {
			// Added as they appear, forgotten when the party empties, so both halves of a swap are recognised.
			if (i === 0 && !newProp?.value) known = new Set();
			else if (newProp?.value) known.add(newProp.value);
		});
	}

	const schedule = watchItemGains({
		clock,
		settle,
		readTotals,
		loaded: () => !!personality(0),
		onGain: (name, before) => {
			let label: string;
			if (isTmHm(name)) {
				if (before > 0) return; // another copy of a TM already owned
				const entry = (g3tmhmMapping as any[]).find((x) => x.tmhmIndex === name);
				label = entry ? `${name} ${entry.Move}` : name;
			} else if (isCriticalGen3Item(name)) {
				label = display(name);
			} else return;
			console.log("Chapter Detected: Item - " + label);
			send("Item - " + label);
		},
	});

	for (const pocket of POCKETS) {
		const slots = P.player?.bag?.[pocket];
		for (const k of Object.keys(slots ?? {})) {
			slots[k]?.item?.change?.(schedule);
			slots[k]?.quantity?.change?.(schedule);
		}
	}
	for (const i of party) P.player?.team?.[i]?.itemHeld?.change?.(schedule);
}
