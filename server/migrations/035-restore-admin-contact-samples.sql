ALTER TABLE contact_requests ADD COLUMN is_sample boolean NOT NULL DEFAULT false;

-- Khôi phục bốn lời nhắn minh họa của trang quản trị trước khi kết nối PostgreSQL.
INSERT INTO contact_requests (subject, name, role, email, phone, sent_at, status, message, is_sample)
VALUES
  ('Không đăng nhập được', 'Nguyễn Minh Anh', 'guest', 'minh.anh@example.com', '',
    TIMESTAMPTZ '2026-11-28 10:40+07', 'new',
    'Em đã thử đặt lại mật khẩu nhưng vẫn chưa đăng nhập được. Nhờ quản trị viên hỗ trợ giúp em.', true),
  ('Hỏi về hạn đăng ký đề tài', 'Trần Nhật Minh', 'student', 'nhat.minh@example.com', '',
    TIMESTAMPTZ '2026-11-28 09:15+07', 'processing',
    'Em muốn hỏi đợt đăng ký đề tài học kỳ này sẽ đóng vào ngày nào ạ?', true),
  ('Góp ý về trang thông báo', 'Lê Thanh Hà', 'guest', 'thanh.ha@example.com', '',
    TIMESTAMPTZ '2026-11-27 16:20+07', 'new',
    'Mình mong có thể tìm các thông báo theo tiêu đề dễ hơn trên điện thoại.', true),
  ('Cập nhật thông tin môn học', 'Phạm Ngọc Linh', 'lecturer', 'ngoc.linh@example.com', '',
    TIMESTAMPTZ '2026-11-27 14:30+07', 'resolved',
    'Nhờ cập nhật tên môn học trong đợt đăng ký sắp tới.', true);
