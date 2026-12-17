export declare class EmbeddingService {
    static chunkContent(data: unknown): string[];
}
export interface Source {
    domainId: number;
    contentItemId: number;
    contentTypeSlug: string;
    version: number;
}
export interface Chunk extends Source {
    chunkIndex: number;
    textChunk: string;
    vector: readonly number[];
}
export type Match = Omit<Chunk, 'vector'> & {
    similarity: number;
};
export type DraftGenerationSemanticContext = {
    query: string;
    results: Match[];
};
export declare function formatSemanticContextForPrompt(semanticContext: {
    query: string;
    results: readonly Pick<Match, 'contentItemId' | 'contentTypeSlug' | 'similarity' | 'textChunk'>[];
}): string;
export type Embed = (input: string[]) => Promise<readonly (readonly number[])[]>;
export declare function indexDocument(domainId: number, source: Source, data: unknown, embed: Embed): Promise<Chunk[]>;
export declare function retrieve(domainId: number, query: string, chunks: readonly Chunk[], embed: Embed, limit?: number): Promise<{
    query: string;
    results: {
        similarity: number;
        chunkIndex: number;
        textChunk: string;
        domainId: number;
        contentItemId: number;
        contentTypeSlug: string;
        version: number;
    }[];
    context: string;
}>;
export type Provider = {
    domainId: number;
    defaultModel?: string;
    invoke(input: {
        model: string;
        prompt: string;
        context: string;
    }): Promise<string>;
};
export declare function invokeModel(domainId: number, providers: ReadonlyMap<string, Provider>, request: {
    provider: string;
    model?: string;
    prompt: string;
}, context: DraftGenerationSemanticContext): Promise<string>;
