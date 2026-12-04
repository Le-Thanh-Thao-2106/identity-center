# Cổng đồ án và Identity Center

Chạy từ thư mục này bằng `python -m http.server 8000` rồi mở `http://localhost:8000/`. Trang chủ là HTML tĩnh và xem được khi chưa đăng nhập. Luồng BreastCare dùng môi trường sản xuất đã cấu hình. Để kiểm tra đăng nhập và cấp quyền xuyên ứng dụng, hãy phục vụ bản thử trên origin HTTPS đã có trong cấu hình CORS và callback của hai ứng dụng, hoặc cấu hình một môi trường thử riêng cho cả hai phía.

| Đồ án | Tình trạng tích hợp |
| --- | --- |
| DA1 | Chờ tên, mô tả, URL ứng dụng và mã nguồn mô đun. |
| DA2 | Có liên kết BreastCare SVM. Identity Center chuyển tiếp yêu cầu đăng nhập và hiện hộp cấp quyền nếu tài khoản cần cấp quyền. |
| DA3 | Có liên kết Dự báo PM2.5 và luồng cấp quyền riêng qua máy chủ Identity Center. |
| DA4 | Chờ tên, mô tả, URL ứng dụng và mã nguồn mô đun. |

Danh mục nằm trong `index.html`. Khi có ứng dụng thật, cập nhật tên và mô tả rồi thêm liên kết HTTPS. Ứng dụng có xác thực tập trung cần hoàn tất đăng ký client và kiểm thử callback trước khi bật liên kết bảo vệ.

## Kiến trúc đề xuất để triển khai dần

Mỗi đồ án sở hữu mã huấn luyện, bộ kiểm thử, mô hình có phiên bản, API dự đoán và mô đun dữ liệu của mình. Cổng đồ án có thể triển khai dưới dạng web tĩnh. Giao diện mỗi ứng dụng gọi API của chính nó. API xác minh danh tính và quyền, nạp mô hình và chỉ kết nối đến kho dữ liệu mà ứng dụng cần.

| Phần | Trách nhiệm |
| --- | --- |
| Huấn luyện | Dùng phiên bản dữ liệu và cấu hình xác định, đánh giá trên tập kiểm thử riêng, lưu mô hình cùng metadata về đặc trưng, phiên bản, chỉ số và yêu cầu môi trường. |
| Triển khai API | Mỗi API có gói triển khai, cấu hình, kiểm tra sẵn sàng và lịch phát hành riêng. Nạp mô hình khi dịch vụ khởi động và cho phép quay về artifact trước nếu phiên bản mới gặp lỗi. |
| Cơ sở dữ liệu | Mỗi API dùng thông tin kết nối riêng và chỉ có quyền trên dữ liệu của dự án. Tách theo cơ sở dữ liệu hoặc theo schema có role riêng tùy hạ tầng. Chạy migration theo từng mô đun. |
| Danh tính | Đích tích hợp là một nhà cung cấp danh tính dùng chung. Mỗi ứng dụng có client, URL callback và phạm vi quyền riêng. API kiểm tra issuer, audience, thời hạn và quyền của access token. |

### Giao diện API cho mô đun mới

| API | Hợp đồng đề xuất |
| --- | --- |
| `GET /health` | Xác nhận dịch vụ đang chạy. Có thể bổ sung `GET /ready` để kiểm tra mô hình đã nạp và các phụ thuộc thiết yếu. |
| `GET /v1/model` | Trả về phiên bản mô hình và phiên bản lược đồ đầu vào. |
| `POST /v1/predict` | Nhận đầu vào đã định kiểu, kiểm tra dữ liệu và trả về dự đoán kèm phiên bản mô hình. |
| `POST /v1/predict/batch` | Dùng khi dự án cần xử lý nhiều mẫu. Đặt giới hạn dữ liệu. Với tác vụ vượt thời gian phản hồi cho phép, dùng hàng đợi và trả mã tác vụ. |

Đây là giao diện đề xuất cho mô đun mới. DA2 hiện dùng các tuyến `/health`, `/metadata`, `/predict` và `/predict/batch` trong FastAPI. DA2 đang lưu tài khoản và lịch sử trong PostgreSQL, và API tài khoản đang nằm cùng backend với dự đoán. Muốn tách dịch vụ danh tính và dữ liệu hoàn toàn cần thay đổi backend, cấu hình triển khai và kiểm thử lại luồng DA2.

### Đăng nhập và hiệu suất

Luồng hiện tại cho DA2 dùng mã một lần và PKCE. Khi bổ sung các dự án khác, đăng ký từng ứng dụng với nhà cung cấp danh tính, cấu hình callback chính xác, dùng Authorization Code với PKCE và cấp quyền theo từng ứng dụng. Lưu mã người dùng do nhà cung cấp danh tính cấp để liên hệ các bản ghi mà từng API sở hữu.

Chỉ tải dữ liệu khi giao diện cần. Trên các màn hình lịch sử, phân trang và đặt chỉ mục dựa trên truy vấn thực tế. Với dự đoán theo lô, dùng suy luận theo mảng và giới hạn kích thước yêu cầu. Khi bật lưu lịch sử, dùng mã yêu cầu để tránh tạo bản ghi trùng nếu người dùng thử lại. Theo dõi độ trễ p50/p95, lỗi dữ liệu đầu vào và các chỉ số mô hình trước khi thay phiên bản. Các thay đổi hiệu suất cần số đo trước và sau trên cùng tập thử.
