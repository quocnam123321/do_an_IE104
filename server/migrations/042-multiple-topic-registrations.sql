ALTER TABLE registrations
  ADD CONSTRAINT registrations_topic_student_key UNIQUE (topic_code, student_account_id),
  DROP CONSTRAINT registrations_topic_code_key;
