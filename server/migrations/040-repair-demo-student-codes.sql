-- Bổ sung MSSV bị bỏ trống trong các thao tác trước đây của sinh viên demo.
UPDATE supervision_invitations
SET student_code = '24520001'
WHERE is_demo AND student_name = 'Nguyễn Minh Anh' AND btrim(student_code) = '';

WITH repaired AS (
  SELECT proposal.id, jsonb_agg(
    CASE WHEN member->>'role' = 'nhom-truong' AND COALESCE(btrim(member->>'code'), '') = ''
      THEN member || '{"name":"Nguyễn Minh Anh","code":"24520001"}'::jsonb
      ELSE member END
    ORDER BY position
  ) AS members
  FROM proposals AS proposal
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(proposal.content #> '{outline,members}') = 'array'
      THEN proposal.content #> '{outline,members}' ELSE '[]'::jsonb END
  ) WITH ORDINALITY AS entry(member, position)
  WHERE proposal.demo_directory_id IS NOT NULL AND NOT (proposal.content ? 'sampleStudent')
  GROUP BY proposal.id
  HAVING bool_or(member->>'role' = 'nhom-truong' AND COALESCE(btrim(member->>'code'), '') = '')
)
UPDATE proposals AS proposal
SET content = jsonb_set(proposal.content, '{outline,members}', repaired.members)
  || '{"sampleStudent":{"name":"Nguyễn Minh Anh","code":"24520001"}}'::jsonb
FROM repaired
WHERE proposal.id = repaired.id;

UPDATE project_members AS member
SET student_code = '24520001'
FROM projects AS project
JOIN registrations AS registration ON registration.id = project.registration_id
JOIN lecturer_topics AS topic ON topic.code = registration.topic_code AND topic.is_demo
WHERE member.project_id = project.id AND member.account_id = registration.student_account_id
  AND member.role = 'nhom-truong' AND member.display_name = 'Nguyễn Minh Anh' AND btrim(member.student_code) = '';

UPDATE project_members AS member
SET student_code = proposal.content #>> '{sampleStudent,code}'
FROM projects AS project
JOIN proposals AS proposal ON proposal.id = project.proposal_id
WHERE member.project_id = project.id AND member.account_id = proposal.student_account_id
  AND member.role = 'nhom-truong' AND btrim(member.student_code) = ''
  AND proposal.demo_directory_id IS NOT NULL
  AND COALESCE(btrim(proposal.content #>> '{sampleStudent,code}'), '') <> '';
