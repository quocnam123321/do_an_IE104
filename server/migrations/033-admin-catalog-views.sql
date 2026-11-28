-- Cung cấp nguồn đọc cho trang Đề tài và hồ sơ của quản trị viên.
-- Chạy cả file sau khi đã áp dụng các migration trước đó. Có thể chạy lại.
-- Các view đọc dữ liệu hiện tại từ bảng gốc, không chèn hay sửa hồ sơ.

CREATE OR REPLACE VIEW public.ie104_admin_catalog_topics AS
SELECT t.code, t.title, t.content, t.registration_round_id, t.status, t.deadline, t.is_demo,
       round.starts_at, round.ends_at, round.source,
       COALESCE(owner.display_name, owner.username, owner.email) AS lecturer,
       EXISTS (SELECT 1 FROM public.registrations r WHERE r.topic_code = t.code) AS registered
FROM public.lecturer_topics t
JOIN public.accounts owner ON owner.id = t.owner_account_id
LEFT JOIN public.registration_rounds round ON round.id = t.registration_round_id;

CREATE OR REPLACE VIEW public.ie104_admin_catalog_projects AS
SELECT p.id, p.status, p.created_at, p.demo_catalog_id, p.demo_team_snapshot,
       proposal.topic_code, proposal.title, proposal.type, proposal.course_id,
       proposal.academic_year, proposal.semester, proposal.content,
       proposal.registration_round_id AS proposal_round_id,
       r.group_name, r.topic_snapshot, r.topic_code AS registered_topic_code, t.registration_round_id,
       COALESCE(owner.display_name, owner.username, owner.email) AS lecturer,
       COALESCE(t.is_demo, proposal.demo_directory_id IS NOT NULL)
         OR p.demo_catalog_id IS NOT NULL AS is_demo,
       (SELECT max(e.published_at) FROM public.project_evaluations e WHERE e.project_id = p.id) AS published_on,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object('name', m.display_name, 'code', m.student_code, 'role', m.role)
                          ORDER BY m.position)
         FROM public.project_members m WHERE m.project_id = p.id
       ), '[]'::jsonb) AS members
FROM public.projects p
LEFT JOIN public.proposals proposal ON proposal.id = p.proposal_id
LEFT JOIN public.registrations r ON r.id = p.registration_id
LEFT JOIN public.lecturer_topics t ON t.code = r.topic_code
JOIN public.accounts owner ON owner.id = p.supervisor_account_id;

CREATE OR REPLACE VIEW public.ie104_admin_catalog_proposals AS
SELECT p.id, p.topic_code, p.title, p.status, p.academic_year, p.semester, p.created_at,
       p.registration_round_id, p.content, p.decision_reason, p.attachment_file_id,
       p.demo_directory_id IS NOT NULL AS is_demo,
       COALESCE(CASE WHEN p.demo_directory_id IS NOT NULL THEN NULLIF(p.content #>> '{sampleStudent,name}', '') END,
                s.display_name, s.username, s.email) AS sender,
       COALESCE(CASE WHEN p.demo_directory_id IS NOT NULL THEN NULLIF(p.content #>> '{sampleStudent,code}', '') END,
                s.account_code) AS sender_code,
       COALESCE(NULLIF(p.content #>> '{supervisorProfile,name}', ''), l.display_name, l.username, l.email) AS lecturer
FROM public.proposals p
JOIN public.accounts s ON s.id = p.student_account_id
JOIN public.accounts l ON l.id = p.lecturer_account_id;

CREATE OR REPLACE VIEW public.ie104_admin_catalog_registrations AS
SELECT r.id, r.topic_code, r.created_at, r.message, r.topic_snapshot, t.title,
       t.registration_round_id, t.is_demo,
       COALESCE(leader.display_name, s.display_name, s.username, s.email) AS sender,
       COALESCE(NULLIF(leader.student_code, ''), s.account_code) AS sender_code,
       COALESCE(NULLIF(r.topic_snapshot #>> '{supervisor,name}', ''), l.display_name, l.username, l.email) AS lecturer
FROM public.registrations r
JOIN public.accounts s ON s.id = r.student_account_id
JOIN public.lecturer_topics t ON t.code = r.topic_code
JOIN public.accounts l ON l.id = t.owner_account_id
LEFT JOIN public.projects p ON p.registration_id = r.id
LEFT JOIN public.project_members leader ON leader.project_id = p.id AND leader.role = 'nhom-truong';

REVOKE ALL ON public.ie104_admin_catalog_topics, public.ie104_admin_catalog_projects,
              public.ie104_admin_catalog_proposals, public.ie104_admin_catalog_registrations FROM PUBLIC;
