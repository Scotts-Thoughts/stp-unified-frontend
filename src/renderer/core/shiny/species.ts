import dexNumbers from "./dexNumbers.json";
import families from "./families.json";

/** Species names, dex numbers and evolution families from gen 5's dex (covers gens 1-5). Used by the shiny art
 * (shinyParty.ts) and by the custom starter's look, which covers its whole family (box/boxStyle.ts). */

/** A species name or art file name for matching: lower case, letters and digits only, ♀/♂ as f/m. */
export function normalSpecies(name: string): string {
    return name.toLowerCase().replace(/♀/g, "f").replace(/♂/g, "m").replace(/[^a-z0-9]/g, "");
}

/** The evolution family a species belongs to (its first stage's name), or null when it has no other stages. */
export function familyOf(species: string): string | null {
    return (families as Record<string, string>)[normalSpecies(species)] ?? null;
}

/** National dex number by species name (gen 3's reader has no dex number). */
export function dexOf(species: string): number | null {
    return (dexNumbers as Record<string, number>)[normalSpecies(species)] ?? null;
}

/** The same species, or two members of one evolution family (Ponyta and Rapidash). */
export function sameFamily(a: string, b: string): boolean {
    if (normalSpecies(a) === normalSpecies(b)) return true;
    const fa = familyOf(a);
    return fa !== null && fa === familyOf(b);
}
