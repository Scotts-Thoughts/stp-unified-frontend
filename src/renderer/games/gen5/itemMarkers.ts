/**
 * gen5's "Item - <name>" chapter markers: which items count, and where the gen5 mappers keep them. The counting is
 * core/logic/itemMarkers.ts. The overlay calls this from `mounted`; tools/markers/ runs the same function over a
 * replay's memory.
 */
import { realClock, SettleWindow, type MarkerClock } from "~/core/logic/battleMarkers";
import { itemNameSet, watchItemGains } from "~/core/logic/itemMarkers";
import { typeBoostingItems } from "./data/typeBoostingItems.js";

/** Items that get "Item" and "Held Item" markers. Spacing and punctuation don't matter (`itemNameSet`). */
const CRITICAL_ITEMS = itemNameSet([
	// Vitamins and Rare Candy
	'HP Up', 'Protein', 'Iron', 'Carbos', 'Calcium', 'Zinc',
	'PP Up', 'PP Max', 'Rare Candy',
	// Gems (single-use type boosters)
	'Normal Gem', 'Fire Gem', 'Water Gem', 'Electric Gem', 'Grass Gem', 'Ice Gem',
	'Fighting Gem', 'Poison Gem', 'Ground Gem', 'Flying Gem', 'Psychic Gem',
	'Bug Gem', 'Rock Gem', 'Ghost Gem', 'Dragon Gem', 'Dark Gem', 'Steel Gem',
	// Battle held items
	'Choice Band', 'Choice Scarf', 'Choice Specs',
	'Life Orb', 'Expert Belt', 'Wise Glasses', 'Muscle Band',
	'Macho Brace', 'Zoom Lens', 'Wide Lens', 'Scope Lens',
	'Razor Claw', 'Razor Fang', 'Quick Claw', "King's Rock",
	'Bright Powder', 'Light Ball', 'Lucky Punch', 'Stick',
	'Thick Club', 'Metal Powder', 'Quick Powder',
	'DeepSeaScale', 'DeepSeaTooth',
	'Light Clay', 'Damp Rock', 'Heat Rock', 'Smooth Rock', 'Icy Rock',
	'Toxic Orb', 'Flame Orb', 'Iron Ball', 'Lagging Tail', 'Sticky Barb',
	'Black Sludge', 'Big Root', 'Shell Bell', 'Leftovers',
	'Mental Herb', 'White Herb', 'Power Herb',
	'Focus Sash', 'Focus Band',
	'Lax Incense', 'Sea Incense', 'Wave Incense', 'Odd Incense',
	'Rock Incense', 'Rose Incense', 'Full Incense', 'Pure Incense',
	'Lucky Egg', 'Amulet Coin', 'Cleanse Tag', 'Soothe Bell',
	'Metronome', 'Eviolite',
	'Float Stone', 'Air Balloon', 'Rocky Helmet', 'Eject Button',
	'Red Card', 'Binding Band', 'Ring Target', 'Absorb Bulb', 'Cell Battery',
	// EV-training held items
	'Power Weight', 'Power Bracer', 'Power Belt',
	'Power Lens', 'Power Band', 'Power Anklet',
	// Berries with a battle effect (every berry picked up counts; this list is for held ones)
	'Cheri Berry', 'Chesto Berry', 'Pecha Berry', 'Rawst Berry', 'Aspear Berry',
	'Leppa Berry', 'Oran Berry', 'Persim Berry', 'Lum Berry', 'Sitrus Berry',
	'Figy Berry', 'Wiki Berry', 'Mago Berry', 'Aguav Berry', 'Iapapa Berry',
	'Occa Berry', 'Passho Berry', 'Wacan Berry', 'Rindo Berry', 'Yache Berry',
	'Chople Berry', 'Kebia Berry', 'Shuca Berry', 'Coba Berry', 'Payapa Berry',
	'Tanga Berry', 'Charti Berry', 'Kasib Berry', 'Haban Berry', 'Colbur Berry',
	'Babiri Berry', 'Chilan Berry',
	'Liechi Berry', 'Ganlon Berry', 'Salac Berry', 'Petaya Berry', 'Apicot Berry',
	'Lansat Berry', 'Starf Berry', 'Enigma Berry',
	'Micle Berry', 'Custap Berry', 'Jaboca Berry', 'Rowap Berry',
	// Evolution stones and items
	'Fire Stone', 'Water Stone', 'Thunder Stone', 'Leaf Stone', 'Moon Stone',
	'Sun Stone', 'Shiny Stone', 'Dusk Stone', 'Dawn Stone', 'Oval Stone',
	'Everstone',
	'Up-Grade', 'Dubious Disc', 'Reaper Cloth', 'Magmarizer', 'Electirizer',
	'Protector', 'Dragon Scale', 'Prism Scale',
	// Type boosters
	...Object.keys(typeBoostingItems),
]);
export const isCriticalGen5Item = (name: unknown): boolean => CRITICAL_ITEMS.has(name);

const POCKETS = ["items", "medicine", "balls", "tmhm", "berries", "battle_items", "key_items"];

// Every TM counts, and of the HMs only HM03 Surf. The mapper may say "HM01", "HM01 Cut" or "Cut".
const BLOCKED_HMS = new Set(["Cut", "Fly", "Strength", "Waterfall", "Dive"]);
const isBlockedHm = (name: string) => BLOCKED_HMS.has(name) || /^HM(?!03)\d{2}\b/.test(name);

export interface Gen5ItemMarkerContext {
	/** `game.properties`: nodes with `.value` and `.change((newProp, oldProp) => …)`. */
	props: any;
	send: (marker: string) => void;
	clock?: MarkerClock;
}

export function wireGen5ItemMarkers({ props: P, send, clock = realClock }: Gen5ItemMarkerContext) {
	const pocketOf = new Map<string, string>();
	const readTotals = () => {
		const totals = new Map<string, number>();
		const add = (name: unknown, count: number) => {
			if (name == null || name === "" || count <= 0) return;
			totals.set(String(name), (totals.get(String(name)) ?? 0) + count);
		};
		for (const pocket of POCKETS) {
			const slots = P.bag?.[pocket];
			for (const k of Object.keys(slots ?? {})) {
				const name = slots[k]?.item?.value;
				if (name) pocketOf.set(String(name), pocket);
				add(name, slots[k]?.quantity?.value ?? 1);
			}
		}
		for (let i = 0; i < 6; i++) add(P.player?.team?.[i]?.held_item?.value, 1);
		return totals;
	};

	// Memory is reloading after a reset (the name blanks and comes back), and a Pokemon from the PC brings its held
	// item (the party size changes).
	const settle = new SettleWindow(clock, 2000);
	P.player?.name?.change?.(() => settle.kick());
	P.player?.team_count?.change?.(() => settle.kick());

	const schedule = watchItemGains({
		clock,
		settle,
		readTotals,
		onGain: (name, before) => {
			const pocket = pocketOf.get(name);
			if (pocket === "tmhm") {
				if (before > 0 || isBlockedHm(name)) return;
			} else if (pocket !== "berries" && !isCriticalGen5Item(name)) return;
			console.log("Chapter Detected: Item - " + name);
			send("Item - " + name);
		},
	});

	for (const pocket of POCKETS) {
		const slots = P.bag?.[pocket];
		for (const k of Object.keys(slots ?? {})) {
			slots[k]?.item?.change?.(schedule);
			slots[k]?.quantity?.change?.(schedule);
		}
	}
	for (let i = 0; i < 6; i++) P.player?.team?.[i]?.held_item?.change?.(schedule);
}
