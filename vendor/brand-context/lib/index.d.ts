import { z } from 'zod';
export declare const slug: z.ZodString;
export declare const brand: z.ZodObject<{
    name: z.ZodString;
    locale: z.ZodString;
    tone: z.ZodString;
    required: z.ZodArray<z.ZodString>;
    forbidden: z.ZodArray<z.ZodString>;
    maxSentenceWords: z.ZodInt;
}, z.core.$strict>;
export declare const prompt: z.ZodObject<{
    template: z.ZodString;
}, z.core.$strict>;
export declare const preset: z.ZodObject<{
    brand: z.ZodString;
    prompt: z.ZodString;
    tags: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
    maxChars: z.ZodInt;
}, z.core.$strict>;
declare const documentBody: z.ZodObject<{
    title: z.ZodString;
    text: z.ZodString;
    tags: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
    locale: z.ZodString;
}, z.core.$strict>;
export declare const resource: z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"brand">;
    body: z.ZodObject<{
        name: z.ZodString;
        locale: z.ZodString;
        tone: z.ZodString;
        required: z.ZodArray<z.ZodString>;
        forbidden: z.ZodArray<z.ZodString>;
        maxSentenceWords: z.ZodInt;
    }, z.core.$strict>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"prompt">;
    body: z.ZodObject<{
        template: z.ZodString;
    }, z.core.$strict>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"preset">;
    body: z.ZodObject<{
        brand: z.ZodString;
        prompt: z.ZodString;
        tags: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
        maxChars: z.ZodInt;
    }, z.core.$strict>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"document">;
    body: z.ZodObject<{
        title: z.ZodString;
        text: z.ZodString;
        tags: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
        locale: z.ZodString;
    }, z.core.$strict>;
}, z.core.$strict>], "kind">;
export declare const write: z.ZodObject<{
    slug: z.ZodString;
    expectedVersion: z.ZodInt;
    resource: z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"brand">;
        body: z.ZodObject<{
            name: z.ZodString;
            locale: z.ZodString;
            tone: z.ZodString;
            required: z.ZodArray<z.ZodString>;
            forbidden: z.ZodArray<z.ZodString>;
            maxSentenceWords: z.ZodInt;
        }, z.core.$strict>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"prompt">;
        body: z.ZodObject<{
            template: z.ZodString;
        }, z.core.$strict>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"preset">;
        body: z.ZodObject<{
            brand: z.ZodString;
            prompt: z.ZodString;
            tags: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
            maxChars: z.ZodInt;
        }, z.core.$strict>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"document">;
        body: z.ZodObject<{
            title: z.ZodString;
            text: z.ZodString;
            tags: z.ZodPipe<z.ZodArray<z.ZodString>, z.ZodTransform<string[], string[]>>;
            locale: z.ZodString;
        }, z.core.$strict>;
    }, z.core.$strict>], "kind">;
}, z.core.$strict>;
export declare const produce: z.ZodObject<{
    slug: z.ZodString;
    expectedVersion: z.ZodInt;
    preset: z.ZodString;
    source: z.ZodObject<{
        itemId: z.ZodInt;
        version: z.ZodInt;
        field: z.ZodString;
    }, z.core.$strict>;
    title: z.ZodString;
    locale: z.ZodString;
    tone: z.ZodString;
}, z.core.$strict>;
export declare function problem(statusCode: number, code: string, message: string): never;
export declare function compose(profile: z.infer<typeof brand>, template: z.infer<typeof prompt>, options: z.infer<typeof preset>, request: z.infer<typeof produce>, source: string): {
    title: string;
    text: string;
    tags: string[];
    locale: string;
};
export type DocumentBody = z.infer<typeof documentBody>;
export {};
