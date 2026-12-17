CREATE INDEX content_item_latest_published
    ON content_item_versions (content_item_id, version DESC, id DESC)
    WHERE status = 'published';
