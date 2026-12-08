/**
 * Where the Box window finds a species' picture: the overlay's species art, newest
 * generation's pool first (it has the most species), then the older pools. Names differ
 * between pools and mappers ("Nidoran♀", "Nidoran F", "NidoranF"; "Farfetch'd", "Farfetchd"),
 * so each pool is tried with a few spellings. Paths are relative to the page, like the overlay's.
 */
const POOLS = ["images/gen5/pokemon/", "images/gen4/pokemon/", "images/gen3/pokemon/", "images/gen2/pokemon/", "images/pokemon/"];

function spellings(species: string): string[] {
    const base = species.trim();
    const out = new Set<string>([base]);
    const words = base.replace(/♀/g, " F").replace(/♂/g, " M").replace(/\s+/g, " ").trim();
    out.add(words);
    out.add(words.replace(/ ([FM])$/, "$1"));
    out.add(base.replace(/['’.]/g, ""));
    out.add(base.charAt(0).toUpperCase() + base.slice(1).toLowerCase());
    out.add(words.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" "));
    out.add(base.replace(/-(.)/g, (_, c: string) => `-${c.toLowerCase()}`));
    return [...out].filter(Boolean);
}

/** Every picture to try, in order. */
export function artCandidates(species: string): string[] {
    const names = spellings(species);
    const out: string[] = [];
    for (const pool of POOLS) for (const name of names) out.push(`${pool}${encodeURIComponent(name).replace(/%20/g, " ")}.webp`);
    return out;
}
