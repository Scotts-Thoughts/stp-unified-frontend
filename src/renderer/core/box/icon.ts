/**
 * Box icons: the Pokémon HOME sprites Solodex uses (PokeAPI `sprites/pokemon/other/home`,
 * shrunk to 128px webp), in `public/images/box-icons/<id>.webp` and `box-icons/shiny/<id>.webp`.
 * Dex 1-649 plus the gen 4-5 forms that have their own sprite; other forms show the base one.
 */

/** PokeAPI ids of alternate forms, by national dex number then the game's form number. */
const FORM_IDS: Record<number, Record<number, number>> = {
    386: { 1: 10001, 2: 10002, 3: 10003 }, // Deoxys: Attack, Defense, Speed
    413: { 1: 10004, 2: 10005 }, // Wormadam: Sandy, Trash
    479: { 1: 10008, 2: 10009, 3: 10010, 4: 10011, 5: 10012 }, // Rotom: Heat, Wash, Frost, Fan, Mow
    487: { 1: 10007 }, // Giratina: Origin
    492: { 1: 10006 }, // Shaymin: Sky
    550: { 1: 10016 }, // Basculin: Blue-Striped
    641: { 1: 10019 }, // Tornadus: Therian
    642: { 1: 10020 }, // Thundurus: Therian
    645: { 1: 10021 }, // Landorus: Therian
};

/** Icon files to try in order: the form's (shiny) sprite, then the base species', then non-shiny. */
export function iconCandidates(dex: number | null | undefined, form: number | null | undefined, shiny: boolean): string[] {
    if (!dex || dex < 1 || dex > 649) return [];
    const ids = [FORM_IDS[dex]?.[form ?? 0], dex].filter((id): id is number => id != null);
    const out: string[] = [];
    for (const s of shiny ? [true, false] : [false])
        for (const id of ids) out.push(`images/box-icons/${s ? "shiny/" : ""}${id}.webp`);
    return out;
}
