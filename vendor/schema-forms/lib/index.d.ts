type JsonObject = Record<string, unknown>;
export type FormFieldType = 'text' | 'textarea' | 'number' | 'checkbox' | 'select' | 'asset' | 'asset-list';
export declare function normalizeFieldType(propertySchema: JsonObject, prefix?: string): FormFieldType | null;
export interface Field {
    name: string;
    label?: string;
    type?: FormFieldType;
    required?: boolean;
    options?: readonly {
        value: string;
        label: string;
    }[];
}
/** Normalize a selection of top-level fields. The host resolves the authorized schema. */
export declare function resolveFields(schema: {
    properties: Record<string, unknown>;
    required?: readonly string[];
}, fields: readonly Field[], prefix?: string): {
    options: {
        value: string;
        label: string;
    }[];
    name: string;
    label: string;
    type: FormFieldType;
    required: boolean;
}[];
export {};
