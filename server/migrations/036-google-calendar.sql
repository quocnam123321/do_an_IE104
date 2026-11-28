ALTER TABLE project_submission_requirements
  ADD COLUMN IF NOT EXISTS calendar_revision integer NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION bump_submission_calendar_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.title, NEW.content, NEW.deadline) IS DISTINCT FROM (OLD.title, OLD.content, OLD.deadline) THEN
    NEW.calendar_revision := OLD.calendar_revision + 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS submission_calendar_revision ON project_submission_requirements;
CREATE TRIGGER submission_calendar_revision
  BEFORE UPDATE OF title, content, deadline ON project_submission_requirements
  FOR EACH ROW EXECUTE FUNCTION bump_submission_calendar_revision();

CREATE TABLE IF NOT EXISTS calendar_demo_items (
  id text PRIMARY KEY,
  topic text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  due timestamptz NOT NULL,
  path text NOT NULL,
  revision integer NOT NULL DEFAULT 0
);

CREATE OR REPLACE VIEW calendar_items AS
  SELECT 'requirement:' || requirement.id AS id, project.id AS project_id,
    COALESCE(project.demo_catalog_id, (CASE WHEN project.proposal_id IS NOT NULL THEN 'DT-DX-' ELSE 'DT-DK-' END) || project.id) AS topic,
    requirement.title, requirement.content AS description, requirement.deadline AS due,
    'pages/sinh-vien/chi-tiet-de-tai-sinh-vien.html?project=' ||
      COALESCE(project.demo_catalog_id, (CASE WHEN project.proposal_id IS NOT NULL THEN 'DT-DX-' ELSE 'DT-DK-' END) || project.id) ||
      '#bai-nop' AS path,
    requirement.calendar_revision AS revision, requirement.id AS requirement_id,
    COALESCE(project.demo_catalog_id IS NOT NULL OR topic.is_demo OR proposal.demo_directory_id IS NOT NULL, false) AS demo
  FROM project_submission_requirements requirement
  JOIN projects project ON project.id = requirement.project_id
  LEFT JOIN proposals proposal ON proposal.id = project.proposal_id
  LEFT JOIN registrations registration ON registration.id = project.registration_id
  LEFT JOIN lecturer_topics topic ON topic.code = registration.topic_code
  UNION ALL
  SELECT id, NULL, topic, title, description, due, path, revision, NULL, true
  FROM calendar_demo_items;

CREATE TABLE IF NOT EXISTS calendar_oauth_states (
  state_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_connections (
  account_id uuid PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
  google_sub text NOT NULL UNIQUE,
  email text NOT NULL,
  refresh_token text NOT NULL,
  discovery_page text,
  discovery_due_at timestamptz DEFAULT now(),
  reconnect_required boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS calendar_event_links (
  account_id uuid NOT NULL REFERENCES calendar_connections (account_id) ON DELETE CASCADE,
  item_id text NOT NULL,
  google_event_id text NOT NULL,
  synced_revision integer NOT NULL DEFAULT -1,
  attempts integer NOT NULL DEFAULT 0,
  retry_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, item_id),
  UNIQUE (account_id, google_event_id)
);

CREATE INDEX IF NOT EXISTS calendar_event_links_sync ON calendar_event_links (retry_at, account_id);
