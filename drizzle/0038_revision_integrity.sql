-- Never discard or silently renumber historic snapshots.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM content_item_versions GROUP BY content_item_id, version HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate content revisions. Review the conflicting snapshots before migrating.';
    END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX content_item_version_unique ON content_item_versions(content_item_id, version);
--> statement-breakpoint
CREATE INDEX jobs_claim_expiry ON jobs(claimed_at) WHERE status = 'running';
