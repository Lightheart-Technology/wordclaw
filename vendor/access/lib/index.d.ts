export declare const ALLOWED_SCOPES: readonly ["content:read", "content:write", "audit:read", "admin"];
export type ApiScope = typeof ALLOWED_SCOPES[number];
export declare function hashApiKey(rawKey: string): string;
export declare function parseScopes(scopesText: string): Set<string>;
export interface Principal {
    actorId: string;
    domainId: number;
    scopes: ReadonlySet<string>;
}
export interface KeyRecord {
    id: number;
    domainId: number;
    keyHash: string;
    scopes: string;
    expiresAt: Date | null;
    revokedAt: Date | null;
}
export declare function authenticate(raw: string | undefined, findByHash: (hash: string) => Promise<KeyRecord | null>, now?: Date): Promise<Principal | null>;
export declare function createAccessPolicy<const S extends string>(names: readonly S[], implications?: readonly (readonly [S, S])[]): {
    authorize: (principal: Principal | null, domainId: number, scope: S, requiredRoles?: readonly string[]) => {
        readonly allowed: false;
        readonly code: "AUTH_REQUIRED";
    } | {
        readonly allowed: false;
        readonly code: "TENANT_ISOLATION_VIOLATION";
    } | {
        readonly allowed: false;
        readonly code: "AUTH_INSUFFICIENT_SCOPE";
    } | {
        readonly allowed: false;
        readonly code: "ROLE_REQUIRED";
    } | {
        readonly allowed: true;
        readonly code: "ALLOWED_SCOPE_MATCH";
    };
    normalizeScopes: (scopes: string[]) => string[];
    serializeScopes: (scopes: string[]) => string;
};
export declare const authorize: (principal: Principal | null, domainId: number, scope: "content:read" | "content:write" | "audit:read" | "admin", requiredRoles?: readonly string[]) => {
    readonly allowed: false;
    readonly code: "AUTH_REQUIRED";
} | {
    readonly allowed: false;
    readonly code: "TENANT_ISOLATION_VIOLATION";
} | {
    readonly allowed: false;
    readonly code: "AUTH_INSUFFICIENT_SCOPE";
} | {
    readonly allowed: false;
    readonly code: "ROLE_REQUIRED";
} | {
    readonly allowed: true;
    readonly code: "ALLOWED_SCOPE_MATCH";
}, normalizeScopes: (scopes: string[]) => string[], serializeScopes: (scopes: string[]) => string;
export declare function maskSecret(secret: string): string;
