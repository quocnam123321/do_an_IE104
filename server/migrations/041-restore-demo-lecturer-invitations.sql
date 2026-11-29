-- Bổ sung ba lời mời của các sinh viên minh họa khác trong supervision-store.js.
WITH samples (id, student_name, student_code, sent_at, subject, message) AS (
  VALUES
    ('f83da633-c8b5-4c35-b786-1965a6228e74'::uuid, 'Trần Quốc Bảo', '23520148',
      TIMESTAMPTZ '2026-11-25 09:45+07', 'Xin hướng dẫn khóa luận về tìm kiếm ngữ nghĩa cho học liệu số',
      'Em dự kiến xây dựng công cụ tìm kiếm theo ngữ nghĩa cho học liệu tiếng Việt. Em mong được trao đổi với thầy về phạm vi và cách đánh giá.'),
    ('e5ff1948-2c01-454a-ac13-8c4e6ae2922d'::uuid, 'Lê Hoàng Gia Huy', '24520312',
      TIMESTAMPTZ '2026-11-24 16:10+07', 'Xin hướng dẫn đồ án IE104 về hệ thống đặt lịch phòng lab',
      'Nhóm em muốn làm website đặt lịch phòng lab theo khung giờ. Nhóm mong thầy góp ý về quy trình đăng ký và điều kiện hủy lịch.'),
    ('3d83b533-ae8d-4e60-9f4d-e775d971d250'::uuid, 'Phạm Ngọc Hà', '24520256',
      TIMESTAMPTZ '2026-11-24 10:30+07', 'Xin hướng dẫn đề tài hệ thống góp ý cho thư viện số',
      'Em muốn dùng đề tài này để tìm hiểu cách thu thập và phân loại góp ý của người dùng thư viện. Em xin hẹn thầy trao đổi về đề cương.')
),
inserted AS (
  INSERT INTO supervision_invitations (
    id, student_account_id, lecturer_account_id, is_demo, student_name, student_code,
    teacher_key, teacher_name, subject, created_at, updated_at
  )
  SELECT samples.id, student.id, lecturer.id, true, samples.student_name, samples.student_code,
    'giang-vien-0', 'ThS. Nguyễn Hoàng An', samples.subject, samples.sent_at, samples.sent_at
  FROM samples
  JOIN accounts AS student ON student.role = 'student' AND student.is_demo
  JOIN accounts AS lecturer ON lecturer.role = 'lecturer' AND lecturer.is_demo
  WHERE NOT EXISTS (
    SELECT 1 FROM supervision_invitations AS existing
    WHERE existing.is_demo AND existing.student_code = samples.student_code
      AND existing.teacher_key = 'giang-vien-0' AND existing.subject = samples.subject
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING id, student_account_id
)
INSERT INTO supervision_invitation_messages (
  invitation_id, position, author_account_id, author_role, message, sent_at
)
SELECT inserted.id, 1, inserted.student_account_id, 'student', samples.message, samples.sent_at
FROM inserted JOIN samples ON samples.id = inserted.id;
