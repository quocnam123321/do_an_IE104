-- Existing accounts remain valid; new registrations provide an institutional code.
ALTER TABLE accounts ADD COLUMN institution_code text;
ALTER TABLE accounts ADD CONSTRAINT accounts_institution_code_format
  CHECK (institution_code IS NULL OR
    (institution_code = upper(institution_code) AND institution_code ~ '^[A-Z0-9._-]{1,32}$'));
CREATE UNIQUE INDEX accounts_role_institution_code_unique
  ON accounts (role, institution_code) WHERE institution_code IS NOT NULL;
