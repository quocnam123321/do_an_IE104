ALTER TABLE admin_notices
  DROP CONSTRAINT admin_notices_kind_check,
  ADD CONSTRAINT admin_notices_kind_check CHECK (kind IN ('academic','system','academic_sample','system_sample')),
  ADD COLUMN sample_recipients jsonb;

-- Khôi phục danh sách mẫu của trang quản trị trước khi kết nối PostgreSQL.
INSERT INTO admin_notices (id, kind, name, body, type, status, created_at, changed_at, published_at)
SELECT id, 'academic_sample', name, body, type, status, notice_date, notice_date,
  CASE WHEN status = 'published' THEN notice_date END
FROM (VALUES
  ('TB-028', 'Kế hoạch đăng ký đồ án học kỳ 1',
    'Sinh viên theo dõi thời gian đăng ký và chọn đề tài phù hợp trong đợt của học kỳ.',
    'plan', 'published', TIMESTAMPTZ '2026-11-16 08:00+07'),
  ('TB-027', 'Hướng dẫn nộp báo cáo tiến độ',
    'Sinh viên nộp báo cáo tiến độ theo yêu cầu của giảng viên hướng dẫn. Kiểm tra tệp và hạn nộp trước khi gửi.',
    'submissions', 'published', TIMESTAMPTZ '2026-11-13 09:00+07'),
  ('TB-026', 'Lịch bảo vệ khóa luận đợt 1',
    'Lịch bảo vệ dự kiến sẽ được cập nhật sau khi xác nhận thời gian và danh sách hội đồng.',
    'defense', 'draft', TIMESTAMPTZ '2026-11-11 15:30+07'),
  ('TB-025', 'Lịch bảo vệ khóa luận học kỳ II',
    'Sinh viên theo dõi lịch bảo vệ và chuẩn bị báo cáo, bài trình bày theo yêu cầu của hội đồng.',
    'defense', 'published', TIMESTAMPTZ '2026-05-18 14:00+07'),
  ('TB-024', 'Lịch nộp báo cáo dự kiến',
    'Lịch dự kiến đã được thay thế bằng hướng dẫn nộp báo cáo mới.',
    'submissions', 'withdrawn', TIMESTAMPTZ '2026-05-12 10:00+07')
) AS samples(id, name, body, type, status, notice_date)
ON CONFLICT (id) DO NOTHING;

-- Lưu tên trong lịch sử mẫu, không tạo mục trong chuông của tài khoản thật.
INSERT INTO admin_notices
  (id, kind, name, body, type, status, audience, created_at, changed_at, sample_recipients)
SELECT id, 'system_sample', name, '', type, 'sent', audience, notice_date, notice_date,
  jsonb_build_array(jsonb_build_object('name', recipient, 'type', audience))
FROM (VALUES
  ('HT-104', 'Có hồ sơ đăng ký mới', 'registration', 'lecturer', TIMESTAMPTZ '2026-11-28 08:45+07', 'Trần Thảo Nguyên'),
  ('HT-103', 'Hồ sơ đề xuất đã được duyệt', 'decision', 'student', TIMESTAMPTZ '2026-11-27 14:30+07', 'Lê Minh Anh'),
  ('HT-102', 'Sắp đến hạn nộp báo cáo', 'reminder', 'student', TIMESTAMPTZ '2026-11-27 08:00+07', 'Trần Nhật Minh'),
  ('HT-101', 'Sinh viên đã nộp báo cáo tiến độ', 'submission', 'lecturer', TIMESTAMPTZ '2026-11-26 16:20+07', 'Nguyễn Minh Khang')
) AS samples(id, name, type, audience, notice_date, recipient)
ON CONFLICT (id) DO NOTHING;

SELECT setval('academic_notice_number', GREATEST(29, last_value + is_called::int), false)
FROM academic_notice_number;
SELECT setval('system_notice_number', GREATEST(105, last_value + is_called::int), false)
FROM system_notice_number;
