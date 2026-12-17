CREATE TABLE studio_subscriptions (
    domain_id integer PRIMARY KEY REFERENCES domains(id) ON DELETE CASCADE,
    tier text NOT NULL CHECK (tier IN ('standard','plus')),
    expires_at timestamptz NOT NULL,
    monthly_budget_cents integer NOT NULL CHECK (monthly_budget_cents >= 0),
    render_cents integer NOT NULL CHECK (render_cents >= 0)
);
--> statement-breakpoint
CREATE TABLE studio_revisions (
    seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    domain_id integer NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('brand','preset','prompt','document')),
    slug text NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    body jsonb NOT NULL,
    origin jsonb,
    charged_cents integer NOT NULL DEFAULT 0 CHECK (charged_cents >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (domain_id, kind, slug, version)
);
--> statement-breakpoint
CREATE INDEX studio_feed ON studio_revisions(domain_id,kind,seq);
--> statement-breakpoint
CREATE INDEX studio_usage ON studio_revisions(domain_id,created_at);
