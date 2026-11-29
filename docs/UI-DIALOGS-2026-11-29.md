# Đăng nhập, hồ sơ và hộp thông báo — 29/11/2026

Nguồn: origin/main `6a4d1497087d04b7da6340a4e4a61a900de6b86a`. Bản sửa tách biệt với checkout GitHub; chưa commit/push/deploy.

## Thay đổi

- Đăng nhập: bỏ tên cá nhân trong các ô tài khoản minh họa, căn giữa tên vai trò. Giữ nguyên endpoint đăng nhập từng vai trò.
- Google: dùng nút GIS medium, outline, rectangular, chữ đăng nhập chung, căn theo chiều rộng form. Không thay callback, nonce, kiểm tra token hay liên kết tài khoản.
- Hồ sơ SV/GV: mở lại nút đổi mật khẩu ở chế độ backend; kiểm tra trống, độ dài, xác nhận khớp rồi hiện thông báo **chỉ là demo, mật khẩu chưa thay đổi**. Không gọi `accountPassword.change`, không lưu nội dung mật khẩu.
- Hồ sơ GV: giữ khoa/bộ môn/học vị mẫu cho đúng tài khoản demo khi API chỉ trả trường liên hệ; tài khoản thật không được gán dữ liệu mẫu. Đọc ảnh đại diện khi khởi tạo. Bỏ nút Hủy trùng chức năng X trong hai hộp chỉnh sửa/mật khẩu của GV.
- Hồ sơ SV: khi tải thất bại, cho phép bấm chỉnh sửa để thử đọc lại; không cho lưu từ dữ liệu tải lỗi.
- Dùng chung mẫu thành công trên các hộp hiện có của SV, GV, quản trị và liên hệ: dấu tích xanh, chữ giữa, X lớn, nền phía sau tối/mờ. Giữ các liên kết xem kết quả và callback điều hướng hiện có.
- Bổ sung thông báo sau duyệt yêu cầu đề tài; duyệt/từ chối yêu cầu mẫu UIT; lưu quyết định lời mời hướng dẫn; tạo/sửa/xóa yêu cầu bài nộp và khóa/mở nhận bài của GV.
- Khôi phục thông báo Google Calendar khi toàn bộ mốc có kết quả added/updated/existing. Thiếu kết quả, trùng ID, ID lạ, trạng thái lạ hoặc failed đều không mở hộp thành công; giữ thông tin trong hộp chọn.
- Sửa lại ngoại lệ thêm thành viên sau tích hợp backend: cập nhật danh sách rồi trả focus, không hiện hộp thành công. Sửa/xóa thành viên vẫn có thông báo.
- X lớn nét mảnh dùng chung trong 46 tài liệu HTML có phần head (47 nguồn HTML đã được rà), bao gồm các hộp tạo động. Biểu tượng 24px, vùng bấm 44px, giữ aria-label và focus. Cập nhật bản dịch tiếng Anh cho nội dung mới.

## Những luồng đã rà và giữ nguyên thời điểm báo thành công

Đăng ký đề tài; tạo/sửa/gửi lại/rút/xóa đề xuất; tạo/sửa/xóa công việc; nộp/cập nhật bài nộp; lưu hồ sơ/ảnh; gửi lời mời mới/hủy lời mời; tạo/sửa đề tài GV; mở/đóng đăng ký; phản hồi bài nộp theo biểu mẫu; công bố đánh giá; thông báo và tài khoản quản trị. Gửi phản hồi trong hội thoại và bình luận công việc không có popup.

## Quy chuẩn dùng chung

Success surface rộng tối đa 28rem, giới hạn theo viewport, nền theo CSS token surface, check 3.5rem, X 24px/vùng bấm 44px. Tiêu đề và mô tả căn giữa, backdrop blur 3px. Không tự đóng. Chỉ trang trí các success dialog đã định danh; không suy luận thành công từ nội dung chữ hoặc thao tác click. Hộp lỗi giữ nguyên.

## Kiểm tra

- `node --test tests/*.test.cjs`: **108/108**. Có kiểm thử mới chứng minh form mật khẩu của cả hai vai trò không gọi dịch vụ ghi; Calendar không báo hoàn tất khi lỗi/một phần/thiếu/trùng/sai ID.
- Kiểm tra cú pháp toàn bộ 196 tệp JS và đường dẫn script/CSS của 47 HTML: không có lỗi ở lần kiểm tra toàn bộ; kiểm tra bổ sung các tệp thay đổi trước khi đóng gói.
- Đã mở giao diện: hồ sơ SV/GV; lưu hồ sơ hai vai trò; form mật khẩu trống và hợp lệ; thông báo demo; Escape và trả focus; lỗi số điện thoại GV; giao diện tiếng Anh; hộp thành công và form mật khẩu ở 390px; đăng nhập căn giữa ở desktop và điện thoại.
- Chưa đăng nhập Google thật, chưa đồng bộ vào lịch Google thật, chưa kiểm thử ghi PostgreSQL trên production. Các endpoint/luồng xác thực được giữ nguyên. Không thay tài khoản hoặc mật khẩu trên Render.
- `web/pages/chung/demo-dang-nhap.html` là trang xem hình thức với nút đăng nhập disabled; **không đưa vào gói chép production**. Trang đăng nhập chức năng local vẫn ở `dang-nhap.html`, tài khoản mẫu sinhvien/giangvien và mật khẩu IE104@2026.

Google ghi rõ nút medium không hiển thị thông tin cá nhân: [Google Identity Services](https://developers.google.com/identity/gsi/web/guides/personalized-button).
