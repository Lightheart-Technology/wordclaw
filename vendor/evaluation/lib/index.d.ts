import { type ReferenceLookup, type ValidationFailure } from '@lightheart/content-schema';
export interface Candidate {
    domainId: number;
    contentItemId: number;
    version: number;
    schema: string;
    data: string;
}
export interface Result {
    domainId: number;
    contentItemId: number;
    version: number;
    schemaHash: string;
    dataHash: string;
    status: 'succeeded' | 'failed';
    code: string | null;
}
export declare function validationOutcome(target: {
    id: number;
    contentTypeId: number;
    status: string;
}, failure: ValidationFailure | null): {
    status: "failed";
    errorMessage: string;
    responseSnapshot: {
        valid: boolean;
        code: string;
        details: {} | null;
        contentItemId?: undefined;
        contentTypeId?: undefined;
        itemStatus?: undefined;
    };
} | {
    status: "succeeded";
    errorMessage: null;
    responseSnapshot: {
        valid: boolean;
        contentItemId: number;
        contentTypeId: number;
        itemStatus: string;
        code?: undefined;
        details?: undefined;
    };
};
export declare function evaluate(domainId: number, rows: readonly Candidate[], lookup?: ReferenceLookup, validate?: (schemaText: string, dataText: string, domainId: number, lookup?: ReferenceLookup) => Promise<ValidationFailure | null>): Promise<Result[]>;
export declare function regressions(domainId: number, baseline: readonly Result[], current: readonly Result[]): {
    contentItemId: number;
    reason: string;
}[];
