export type ContentItemCursor = {
    preciseTimestamp?: string;
    createdAt: Date;
    id: number;
};
export declare function encodeContentItemsCursor(createdAt: Date | string, id: number): string;
export declare function decodeContentItemsCursor(cursor: string): ContentItemCursor | null;
