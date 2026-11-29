-- Khôi phục bốn lời mời của hồ sơ Nguyễn Minh Anh trong supervision-store.js.
WITH samples (id, teacher_key, teacher_name, sent_at, subject, message) AS (
  VALUES
    ('811b7839-f487-471f-9ece-7d8d59bf35b7'::uuid, 'giang-vien-0', 'ThS. Nguyễn Hoàng An',
      TIMESTAMPTZ '2026-11-25 14:20+07', 'Mời đồng hướng dẫn đề tài Website quản lý hoạt động học tập',
      'Em muốn trao đổi về cách thiết kế phần theo dõi tiến độ học tập và kiểm thử với dữ liệu mẫu. Thầy có thể góp ý cho nhóm em được không ạ?'),
    ('3f6ddc50-0bf3-45af-a5d9-e5f419bf2051'::uuid, 'giang-vien-1', 'TS. Nguyễn Văn Kiệt',
      TIMESTAMPTZ '2026-11-24 09:00+07', 'Xin hướng dẫn đề tài tìm kiếm tài liệu học tập tiếng Việt',
      'Em muốn xây dựng công cụ tìm tài liệu theo nội dung câu hỏi. Em mong thầy góp ý về cách chọn dữ liệu và đánh giá kết quả tìm kiếm.'),
    ('7a59dad3-92ba-44a7-afbc-7c3924b8238b'::uuid, 'giang-vien-3', 'PGS.TS. Nguyễn Tấn Cầm',
      TIMESTAMPTZ '2026-11-23 16:00+07', 'Xin hướng dẫn đề tài nhận diện email giả mạo',
      'Em dự định làm công cụ đánh dấu email có dấu hiệu giả mạo. Em mong thầy góp ý để xác định phạm vi phù hợp với đồ án môn học.'),
    ('b411d5a7-60e6-4d9e-80af-50496f872c23'::uuid, 'giang-vien-37', 'ThS. Tạ Thu Thủy',
      TIMESTAMPTZ '2026-11-22 10:00+07', 'Xin hướng dẫn đề tài phân loại phản hồi sinh viên',
      'Em muốn phân loại phản hồi khảo sát theo chủ đề. Em xin cô góp ý về cách xây dựng bộ nhãn và đánh giá mô hình.')
),
inserted AS (
  INSERT INTO supervision_invitations (
    id, student_account_id, lecturer_account_id, is_demo, student_name, student_code,
    teacher_key, teacher_name, subject, created_at, updated_at
  )
  SELECT samples.id, student.id, lecturer.id, true, 'Nguyễn Minh Anh', '24520001',
    samples.teacher_key, samples.teacher_name, samples.subject, samples.sent_at, samples.sent_at
  FROM samples
  JOIN accounts AS student ON student.role = 'student' AND student.is_demo
  JOIN accounts AS lecturer ON lecturer.role = 'lecturer' AND lecturer.is_demo
  WHERE NOT EXISTS (
    SELECT 1 FROM supervision_invitations AS existing
    WHERE existing.is_demo AND existing.student_account_id = student.id
      AND existing.teacher_key = samples.teacher_key AND existing.subject = samples.subject
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING id, student_account_id
)
INSERT INTO supervision_invitation_messages (
  invitation_id, position, author_account_id, author_role, message, sent_at
)
SELECT inserted.id, 1, inserted.student_account_id, 'student', samples.message, samples.sent_at
FROM inserted JOIN samples ON samples.id = inserted.id;
