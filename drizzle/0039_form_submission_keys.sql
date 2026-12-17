CREATE TABLE form_submission_keys (
    domain_id integer NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    form_id integer NOT NULL REFERENCES form_definitions(id) ON DELETE CASCADE,
    key_hash text NOT NULL,
    PRIMARY KEY (domain_id, form_id, key_hash)
);
