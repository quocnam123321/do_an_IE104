UPDATE accounts
SET status = 'rejected'
WHERE role = 'admin' AND is_demo AND status = 'active';

DROP INDEX accounts_demo_role_key;
CREATE UNIQUE INDEX accounts_demo_role_key ON accounts (role)
WHERE is_demo AND (role <> 'admin' OR status = 'active');

INSERT INTO accounts (role, status, display_name, is_demo)
VALUES ('admin', 'active', 'Quản trị viên', true);
