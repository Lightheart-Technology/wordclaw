export class EmbeddingService {
    static chunkContent(data) {
        if (!data)
            return [];
        const chunks = [];
        // Flatten object into readable text
        let flatText = '';
        let parsedData = data;
        if (typeof data === 'string') {
            try {
                parsedData = JSON.parse(data);
            }
            catch (e) { }
        }
        if (typeof parsedData === 'object' && parsedData !== null) {
            for (const [key, value] of Object.entries(parsedData)) {
                // Skip metadata fields that add noise to vectors and search results
                if (['slug', 'coverImage', 'authorId', 'category', 'readTimeMinutes', 'avatarUrl', 'socialLinks', 'id'].includes(key))
                    continue;
                if (value && typeof value === 'string') {
                    flatText += `${value}\n\n`;
                }
                else if (value && typeof value !== 'object') {
                    flatText += `${value}\n\n`;
                }
                else if (Array.isArray(value)) {
                    flatText += `${value.join(', ')}\n\n`;
                }
            }
        }
        else {
            flatText = String(parsedData);
        }
        flatText = flatText.trim();
        if (!flatText)
            return [];
        // Chunk on sentence/newline boundaries, falling back to word boundaries
        const chunkSize = 1000;
        if (flatText.length <= chunkSize) {
            chunks.push(flatText);
        }
        else {
            let remaining = flatText;
            while (remaining.length > 0) {
                if (remaining.length <= chunkSize) {
                    chunks.push(remaining);
                    break;
                }
                let splitAt = -1;
                // Try to split at a sentence boundary (.\n or .\s)
                for (let i = chunkSize - 1; i > chunkSize * 0.5; i--) {
                    const ch = remaining[i];
                    if (ch === '\n' || (ch === ' ' && i > 0 && '.!?'.includes(remaining[i - 1]))) {
                        splitAt = i + 1;
                        break;
                    }
                }
                // Fall back to word boundary
                if (splitAt === -1) {
                    for (let i = chunkSize - 1; i > chunkSize * 0.5; i--) {
                        if (remaining[i] === ' ' || remaining[i] === '\n') {
                            splitAt = i + 1;
                            break;
                        }
                    }
                }
                // Last resort: hard split at chunkSize
                if (splitAt === -1) {
                    splitAt = chunkSize;
                }
                chunks.push(remaining.slice(0, splitAt).trimEnd());
                remaining = remaining.slice(splitAt).trimStart();
            }
        }
        return chunks;
    }
}
export function formatSemanticContextForPrompt(semanticContext) {
    return [
        `Semantic search query: ${semanticContext.query}`,
        ...semanticContext.results.map((result, index) => [
            `${index + 1}. contentItemId=${result.contentItemId}, contentType=${result.contentTypeSlug}, similarity=${result.similarity.toFixed(4)}`,
            result.textChunk,
        ].join('\n')),
    ].join('\n\n');
}
function magnitude(vector) {
    const length = Math.sqrt(vector.reduce((sum, n) => sum + n * n, 0));
    if (!Number.isFinite(length) || !length || !vector.every(Number.isFinite))
        throw new Error('INVALID_VECTOR');
    return length;
}
function checkDomain(id) {
    if (!Number.isSafeInteger(id) || id < 1)
        throw new Error('INVALID_DOMAIN');
}
export async function indexDocument(domainId, source, data, embed) {
    checkDomain(domainId);
    if (source.domainId !== domainId)
        throw new Error('TENANT_ISOLATION_VIOLATION');
    const texts = EmbeddingService.chunkContent(data);
    if (!texts.length)
        return [];
    const vectors = await embed([...texts]);
    if (vectors.length !== texts.length)
        throw new Error('EMBEDDING_COUNT_MISMATCH');
    return texts.map((textChunk, chunkIndex) => {
        const vector = vectors[chunkIndex];
        magnitude(vector);
        if (vector.length !== vectors[0].length)
            throw new Error('DIMENSION_MISMATCH');
        return { domainId, contentItemId: source.contentItemId, contentTypeSlug: source.contentTypeSlug,
            version: source.version, textChunk, chunkIndex, vector: [...vector] };
    });
}
export async function retrieve(domainId, query, chunks, embed, limit = 5) {
    checkDomain(domainId);
    if (!query.trim() || !Number.isSafeInteger(limit) || limit < 1)
        throw new Error('INVALID_QUERY');
    const vectors = await embed([query]);
    if (vectors.length !== 1)
        throw new Error('EMBEDDING_QUERY_EMPTY');
    const target = vectors[0];
    const length = magnitude(target);
    const results = chunks.filter(chunk => chunk.domainId === domainId).map(({ vector, ...row }) => {
        if (vector.length !== target.length)
            throw new Error('DIMENSION_MISMATCH');
        const norm = magnitude(vector);
        const similarity = vector.reduce((sum, value, i) => sum + (value / norm) * (target[i] / length), 0);
        return { ...row, similarity };
    }).sort((a, b) => b.similarity - a.similarity || a.contentItemId - b.contentItemId
        || a.chunkIndex - b.chunkIndex).slice(0, limit);
    return { query, results, context: formatSemanticContextForPrompt({ query, results }) };
}
export function invokeModel(domainId, providers, request, context) {
    checkDomain(domainId);
    const provider = providers.get(request.provider);
    if (!provider || provider.domainId !== domainId || context.results.some(r => r.domainId !== domainId)) {
        throw new Error('UNAVAILABLE_PROVIDER_OR_CONTEXT');
    }
    const model = request.model?.trim() || provider.defaultModel?.trim();
    if (!model || !request.prompt.trim())
        throw new Error('MISSING_MODEL_OR_PROMPT');
    return provider.invoke({ model, prompt: request.prompt, context: formatSemanticContextForPrompt(context) });
}
