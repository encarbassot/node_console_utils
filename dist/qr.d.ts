import { type QrNode } from './contract.ts';
/** Anything with the modules of a QR: `qrcode`'s `create(t).modules` ({ size, data }), or rows of booleans. */
export type QrMatrix = {
    size: number;
    data: ArrayLike<number | boolean>;
} | ArrayLike<ArrayLike<number | boolean>>;
/** The `qr` node of a matrix, big (two columns per module) unless you say otherwise. */
export declare function qrNode(m: QrMatrix, opts?: {
    big?: boolean;
}): QrNode;
/** Does a QR of `size` modules fit, leaving `chrome` rows for the rest? Big mode, quiet zone included. */
export declare function qrFits(size: number, term: {
    cols?: number;
    rows?: number;
}, chrome?: number): {
    fits: boolean;
    cols: number;
    rows: number;
};
/** What to say instead of a QR that does not fit. */
export declare function qrMissing(miss: {
    cols: number;
    rows: number;
}): string;
/** The node for a text, encoded by the `qrcode` package when the project has it (error correction L). */
export declare function qrFromText(text: string, opts?: {
    big?: boolean;
}): Promise<QrNode>;
