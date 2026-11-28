-- Thêm người nhận minh họa vào cơ sở dữ liệu demo IE104.
-- Các hồ sơ có mã ổn định và không có thông tin đăng nhập.
WITH samples (code, name) AS (
  VALUES
    ('23529901', 'Nguyễn An Khôi'),
    ('23529902', 'Trần Gia Hân'),
    ('23529903', 'Lê Phương Nam'),
    ('23529904', 'Phạm Tú Anh'),
    ('24529901', 'Võ Minh Châu'),
    ('24529902', 'Đặng Thiên Phúc'),
    ('24529903', 'Bùi Hải Yến'),
    ('24529904', 'Đỗ Hoàng Sơn'),
    ('25529901', 'Hồ Thanh Hà'),
    ('25529902', 'Vũ Nhật Khang'),
    ('25529903', 'Mai Ngọc Trâm'),
    ('25529904', 'Cao Quang Huy')
)
INSERT INTO accounts (id, display_name, account_code, role, status)
SELECT md5('ie104:notice-student-sample:' || code)::uuid,
  name || ' (mẫu)', code, 'student', 'active'
FROM samples
ON CONFLICT DO NOTHING
RETURNING account_code;
