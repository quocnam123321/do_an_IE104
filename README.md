# Quản lý đồ án và khóa luận tốt nghiệp

Đồ án môn **IE104 · Internet và Công nghệ Web · UIT · Nhóm 7**. Website hỗ trợ sinh viên, giảng viên và quản trị viên theo dõi đồ án môn học và khóa luận tốt nghiệp, từ đợt đăng ký đến khi công bố kết quả đánh giá.

## Dùng thử website
Link website: https://quanlydoanvakhoaluan.onrender.com
Xem [trang Giới thiệu của website](https://quanlydoanvakhoaluan.onrender.com/pages/chung/gioi-thieu.html).
Mở [trang đăng nhập của bản demo](https://quanlydoanvakhoaluan.onrender.com/pages/chung/dang-nhap.html) và chọn vai trò trong mục **Tài khoản minh họa**. Các tài khoản minh họa dùng chung cơ sở dữ liệu của bản demo.

| Vai trò | Cách sử dụng |
| --- | --- |
| **Sinh viên** | Vào **Đăng ký đề tài** để đăng ký đề tài đang mở hoặc tạo đề xuất theo đợt đăng ký. Mở **Đề tài của tôi** để theo dõi hồ sơ, cập nhật tiến độ, nộp bài và xem kết quả đánh giá. Dùng **Lịch hạn nộp** để xem các mốc và lọc theo đề tài. |
| **Giảng viên** | Vào **Quản lý đề tài** để tạo đề tài và chuyển giữa **Đã tạo** và **Đang hướng dẫn**. Trong chi tiết đề tài đang hướng dẫn, giảng viên có thể theo dõi tiến độ, quản lý yêu cầu bài nộp, phản hồi và công bố kết quả. Dùng **Yêu cầu chờ duyệt** để xử lý đề xuất và lời mời hướng dẫn. |
| **Quản trị viên** | Dùng **Tài khoản**, **Học kỳ và đợt đăng ký**, **Đề tài và hồ sơ**, **Thông báo** và **Yêu cầu liên hệ** để quản lý tài khoản, đợt đăng ký, hồ sơ và nội dung của hệ thống. |

Khách có thể xem **Giới thiệu**, **Hướng nghiên cứu**, **Thông báo** và gửi lời nhắn qua **Liên hệ**. Giao diện có nút chuyển tiếng Việt và tiếng Anh trên các trang có hỗ trợ.

## Cấu trúc mã nguồn

Giao diện dùng HTML5, CSS3 và JavaScript thuần. Express phục vụ giao diện và API trên cùng địa chỉ. Máy chủ Node.js xử lý đăng nhập, phân quyền theo vai trò và lưu dữ liệu nghiệp vụ trong PostgreSQL.

```text
web/
├── pages/
│   ├── chung/          Đăng nhập, giới thiệu, thông báo và liên hệ
│   ├── sinh-vien/      Đăng ký, đề xuất, đề tài và lịch hạn nộp
│   ├── giang-vien/     Quản lý đề tài, hướng dẫn và duyệt yêu cầu
│   └── quan-tri/      Các màn hình quản trị
└── assets/            CSS, JavaScript, hình ảnh, phông chữ và tệp mẫu
server/
├── src/               Express API, xác thực và truy vấn PostgreSQL
├── migrations/        Cập nhật cơ sở dữ liệu và nạp dữ liệu minh họa đi kèm
├── seeds/             Dữ liệu mẫu bổ sung cho môi trường phát triển
└── test/              Kiểm thử phía máy chủ
tests/                 Kiểm thử JavaScript phía trình duyệt
scripts/               Script hỗ trợ kiểm tra dữ liệu mẫu
docs/                  Tài liệu chức năng, thiết kế và mã nguồn
```

## Chạy trên máy

Cài **Node.js 24 trở lên** và chạy PostgreSQL. Tạo một cơ sở dữ liệu do tài khoản kết nối sở hữu. Sau đó, từ thư mục gốc của repo, dùng PowerShell để sao chép [tệp cấu hình mẫu](server/.env.example).

```powershell
Copy-Item server/.env.example server/.env
```

Điền `DATABASE_URL` trong `server/.env` theo cấu hình PostgreSQL trên máy. Giữ `HOST=127.0.0.1` và `PORT=3000` để dùng địa chỉ mặc định bên dưới. Nếu đặt `APP_ORIGIN`, dùng đúng địa chỉ mở trong trình duyệt, ví dụ `http://localhost:3000`.

Chạy các lệnh sau từ thư mục gốc. `db:migrate` tạo các bảng và nạp dữ liệu minh họa đi kèm migration.

```powershell
cd server
npm.cmd ci
npm.cmd run db:migrate
npm.cmd run start:demo
```

Mở [trang đăng nhập trên máy](http://localhost:3000/pages/chung/dang-nhap.html). Khi PostgreSQL đã kết nối, [trang kiểm tra máy chủ](http://localhost:3000/api/health) trả về `{"status":"ok","database":"connected"}`.

`start:demo` bật `IE104_DEMO_MODE=1` và `IE104_DEMO_ADMIN=1` từ [cấu hình demo](server/deploy-demo.env). Để ẩn nút **Quản trị viên** trong khung minh họa, đặt `IE104_DEMO_ADMIN=0` trong `server/.env`. Để chạy ngoài chế độ minh họa, dùng `npm.cmd start` với `IE104_DEMO_MODE` để trống hoặc bằng `0`.

## Triển khai bản demo trên Render

Tạo **Web Service** từ repo, để trống **Root Directory** và chọn Node.js 24 trở lên. Đặt `DATABASE_URL` theo cơ sở dữ liệu của bản demo và `APP_ORIGIN` bằng địa chỉ HTTPS của website, chỉ gồm giao thức và tên miền. [Hướng dẫn triển khai Express trên Render](https://render.com/docs/deploy-node-express-app)

| Mục | Lệnh |
| --- | --- |
| **Build Command** | `npm --prefix server ci && npm --prefix server run db:migrate` |
| **Start Command** | `npm --prefix server run start:demo` |

## Tích hợp Google

Các thiết lập dưới đây chỉ cần khi dùng tính năng Google.

- **Đăng nhập Google** dùng `GOOGLE_CLIENT_ID`. Thêm địa chỉ website đang chạy vào **Authorized JavaScript origins** của OAuth client. [Hướng dẫn Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
- **Google Calendar** dùng `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` và `GOOGLE_CALENDAR_REDIRECT_URI`. Bật Google Calendar API rồi đăng ký **Authorized redirect URI** cho OAuth client dạng **Web application**. Khi chạy trên máy, dùng `http://localhost:3000/api/calendar/oauth/callback`. Trên Render, dùng địa chỉ HTTPS của bản demo với cùng đường dẫn. Địa chỉ này phải khớp với `APP_ORIGIN` về giao thức, tên miền và cổng nếu có. [Hướng dẫn OAuth phía máy chủ](https://developers.google.com/identity/protocols/oauth2/web-server)
- Tạo `CALENDAR_TOKEN_KEY` bằng 32 byte ngẫu nhiên, biểu diễn dưới dạng 64 ký tự hex. Giữ nguyên khóa giữa các lần triển khai để máy chủ đọc được các kết nối lịch đã lưu. Lưu khóa và client secret trong cấu hình riêng của máy chủ, rồi khởi động lại Express.

Sinh viên và giảng viên mở **Lịch hạn nộp → Thêm vào Google Calendar**, chọn mốc và cấp quyền bằng tài khoản Google có cùng email với tài khoản IE104. Tài khoản minh họa dùng chung chưa hỗ trợ kết nối lịch cá nhân. Giảng viên xuất các hạn thuộc đề tài có quyền hướng dẫn; liên kết trong sự kiện và trang trở về sau khi kết nối đều theo đúng vai trò. Có thể thêm lại một mốc đã xóa khỏi Google Calendar. Khi giảng viên đổi hạn của yêu cầu bài nộp đã liên kết, Express cập nhật sự kiện trong lần đồng bộ tiếp theo nếu máy chủ đang chạy. Với mốc báo cáo tiến độ/cuối cùng, chọn thêm lại để cập nhật ngày mới.

Bản IE104 trên Render dùng OAuth **External / In production**. Quyền Google Calendar cấp ở chế độ này không chịu giới hạn bảy ngày của **Testing**. Sinh viên đã kết nối khi còn ở chế độ **Testing** có thể cần cấp quyền lại một lần khi token cũ hết hạn. [Thời hạn token theo Google](https://developers.google.com/identity/protocols/oauth2#expiration)

## Kiểm thử và tài liệu

Sau khi cài phần phụ thuộc của máy chủ, chạy lệnh sau từ thư mục gốc của repo.

```powershell
node --test tests/*.test.cjs server/test/*.test.js
```

Các bài kiểm thử tích hợp PostgreSQL mặc định được bỏ qua và có điều kiện kích hoạt trong [`server/test/`](server/test/). Xem thêm [tài liệu hệ thống](docs/tai-lieu-he-thong/README.md) để tra cứu danh mục trang, luồng dữ liệu và mã nguồn.
