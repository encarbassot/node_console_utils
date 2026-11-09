export declare function graphemes(s: string): string[];
export declare function codePointWidth(cp: number): 0 | 1 | 2;
/** A grapheme's cells: 0, 1 or 2 for an emoji; a script with spacing marks may add up to more. */
export declare function graphemeWidth(g: string): number;
export declare function stringWidth(s: string): number;
