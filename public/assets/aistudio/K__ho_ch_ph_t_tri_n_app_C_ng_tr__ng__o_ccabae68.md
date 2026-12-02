# Kế hoạch phát triển app Công trường ảo

Dec 2, 2026 · @nguyễn trọng cao

## 1. Tổng quan

"Công trường ảo" gồm 3 sản phẩm dùng chung một backend: app mobile (Android + iOS) cho công nhân, kỹ sư; web admin cho Ban chỉ huy, kế toán; API trung tâm. Mục tiêu là chấm công tự động bằng GPS tại 4 mốc/ngày, phát hiện rời vị trí, tự tổng hợp công – tiền công và xuất bảng công không cần nhập tay.

**Mục tiêu đo được (MVP):**

- Công nhân chấm công không quá 1 thao tác chạm/mốc; ≥ 90% mốc được ghi nhận tự động.
- Bảng công tháng xuất ra Excel trong < 1 phút, không phải chỉnh tay.
- Giảm ≥ 80% thời gian tổng hợp công, tính lương so với chấm công giấy.
- Chạy ổn trên điện thoại Android tầm thấp (RAM 3 GB, Android 10+) và iOS 16+.

**Phạm vi MVP:** 1 công ty, nhiều công trường, đến 1.000 công nhân, 50 người dùng admin. **Ngoài phạm vi MVP** (giai đoạn sau): nhận diện khuôn mặt chống chấm hộ, OCR căn cước, tích hợp phần mềm kế toán, đa công ty (multi-tenant).

**Cách dùng tài liệu này với Agent:** giao từng giai đoạn ở Mục 10 làm một lượt việc; mỗi lượt Agent phải đọc Mục 4 (quy tắc nghiệp vụ), Mục 6 (dữ liệu) và đạt tiêu chí ở Mục 11 trước khi chuyển lượt.

## 2. Vai trò người dùng và phân quyền

Phân quyền theo vai trò (RBAC) gắn với phạm vi công trường: một người chỉ thấy dữ liệu của công trường được giao, trừ Admin và Kế toán.

| Vai trò | Kênh dùng | Quyền chính |
| --- | --- | --- |
| Công nhân | App mobile | Chấm công, xem công – tiền công của mình, gửi giải trình, xin nghỉ |
| Kỹ sư / Giám sát | App mobile + web (xem) | Như công nhân; xem điểm danh tổ đội phụ trách theo thời gian thực; xác nhận cấp 1 |
| Tổ trưởng | App mobile | Như công nhân; xem quân số tổ; xác nhận công cấp 1 cho tổ |
| Chỉ huy trưởng công trường | Web + app | Duyệt giải trình, đơn nghỉ, chốt bảng công công trường; nhận cảnh báo rời vị trí |
| Kế toán / Nhân sự | Web | Quản lý hồ sơ, CCCD, hợp đồng, đơn giá; tính lương; xuất bảng công, bảng lương |
| Admin hệ thống | Web | Cấu hình công ty, công trường, vùng GPS, ca làm, ngày lễ, tài khoản, nhật ký hệ thống |

Quy tắc chung: mọi thao tác sửa công, duyệt, xem CCCD/hợp đồng đều ghi nhật ký (ai, lúc nào, giá trị cũ – mới). Công nhân không sửa được dữ liệu chấm công gốc; mọi điều chỉnh đi qua giải trình và phê duyệt.

## 3. Tính năng chi tiết

App mobile chỉ làm những việc công nhân cần mỗi ngày; mọi cấu hình, duyệt, tính tiền dồn về web admin. Mã tính năng (M-xx, W-xx) dùng để Agent đặt tên nhánh, commit và test.

### 3.1 App mobile (công nhân, kỹ sư, tổ trưởng)

| Mã | Tính năng | Mô tả | Ưu tiên |
| --- | --- | --- | --- |
| M-01 | Đăng nhập | Số điện thoại + mã PIN 6 số (Admin cấp tài khoản, không tự đăng ký); lần đầu xác thực OTP SMS/Zalo; sau đó mở bằng vân tay/Face ID. Gắn 1 thiết bị/1 tài khoản | MVP |
| M-02 | Xin quyền vị trí | Màn hướng dẫn bằng hình: cho phép vị trí "Luôn luôn", tắt tối ưu pin (Android). Kiểm tra lại mỗi lần mở app | MVP |
| M-03 | Màn Hôm nay | Vòng trạng thái lớn: đang trong/ngoài công trường, khoảng cách tới vùng, 4 ô mốc (đã chấm/chưa), mốc kế tiếp và giờ | MVP |
| M-04 | Chấm công tự động | Vào vùng GPS trong khung giờ mốc → tự ghi nhận, đẩy thông báo "Đã chấm vào sáng 06:52" | MVP |
| M-05 | Chấm công 1 chạm | Nút lớn dự phòng khi tự động không chạy; chụp ảnh selfie kèm theo (lưu làm bằng chứng) | MVP |
| M-06 | Cảnh báo rời vị trí | Rời vùng trong giờ làm quá ngưỡng → thông báo cho công nhân và chỉ huy | MVP |
| M-07 | Chế độ mất mạng | Lưu sự kiện chấm công trên máy (có chữ ký thời gian), tự gửi khi có mạng | MVP |
| M-08 | Lịch công | Lịch tháng tô màu theo trạng thái ngày: đủ công, thiếu mốc, nghỉ phép, lễ, chờ duyệt | MVP |
| M-09 | Giải trình công | Chọn ngày/mốc bị thiếu → chọn lý do có sẵn + ghi âm hoặc gõ ngắn + ảnh → gửi | MVP |
| M-10 | Xin nghỉ | Chọn ngày, nửa ngày/cả ngày, loại nghỉ, lý do → theo dõi trạng thái duyệt | MVP |
| M-11 | Tiền công | Công tháng, tăng ca, đơn giá, tạm tính tiền công, tạm ứng, phiếu lương khi đã chốt | MVP |
| M-12 | Thông báo | Kết quả duyệt, nhắc chấm công, lịch nghỉ lễ, tin từ Ban chỉ huy | MVP |
| M-13 | Màn tổ trưởng/kỹ sư | Danh sách quân số tổ: có mặt/chưa đến/rời vị trí; xác nhận công cấp 1 | MVP |
| M-14 | Hồ sơ của tôi | Xem thông tin cá nhân, hợp đồng (chỉ đọc), đổi PIN | MVP |
| M-15 | Nhận diện khuôn mặt | So khớp selfie với ảnh gốc để chống chấm hộ | GĐ2 |

### 3.2 Web admin

| Mã | Tính năng | Mô tả | Ưu tiên |
| --- | --- | --- | --- |
| W-01 | Bảng điều khiển | Quân số hôm nay theo công trường/tổ, đi muộn, vắng, đang rời vị trí; bản đồ chấm công | MVP |
| W-02 | Công trường & vùng GPS | Tạo công trường, vẽ vùng trên bản đồ (hình tròn bán kính hoặc đa giác), sai số cho phép | MVP |
| W-03 | Ca làm việc | Mẫu ca: giờ 4 mốc, dung sai đi muộn/về sớm, nghỉ trưa, tăng ca; gán ca theo công trường/tổ | MVP |
| W-04 | Nhân sự | Hồ sơ công nhân, kỹ sư; tổ đội; gán công trường; khóa/mở tài khoản; reset thiết bị | MVP |
| W-05 | Hồ sơ CCCD, hợp đồng | Tải ảnh CCCD 2 mặt, hợp đồng PDF; cảnh báo hợp đồng sắp hết hạn 30 ngày; xem có ghi nhật ký | MVP |
| W-06 | Duyệt giải trình, đơn nghỉ | Hàng chờ duyệt theo công trường, duyệt hàng loạt, trả lại kèm lý do | MVP |
| W-07 | Ngày lễ | Danh mục lễ, Tết theo năm, nghỉ bù; ngày làm bù; áp dụng toàn công ty hoặc từng công trường | MVP |
| W-08 | Bảng công | Bảng công tháng dạng lưới người × ngày, ký hiệu công; sửa có lý do; chốt/mở chốt | MVP |
| W-09 | Đơn giá & tiền công | Đơn giá ngày công theo người/bậc thợ, hệ số tăng ca, phụ cấp, tạm ứng, khấu trừ | MVP |
| W-10 | Xuất báo cáo | Bảng chấm công, bảng lương (Excel theo mẫu công ty, PDF có chỗ ký), chi tiết chấm công thô | MVP |
| W-11 | Thông báo | Gửi tin tới công trường/tổ/cá nhân | MVP |
| W-12 | Nhật ký hệ thống | Tra cứu thao tác sửa công, duyệt, xem hồ sơ | MVP |
| W-13 | Tích hợp kế toán, nhận diện mặt, OCR CCCD | API xuất sang phần mềm kế toán; OCR tự điền hồ sơ | GĐ2 |
| W-21 | Nhập danh sách công nhân từ file | Nhập hàng loạt họ tên, SĐT, PIN ban đầu, vai trò, công trường, tổ, đơn giá… từ Excel/CSV; kiểm tra lỗi trước khi nhập, hoàn tác được (xem Mục 3.4) | MVP |

### 3.3 Bản đồ công trường ảo (app + web)

Mỗi công trường thật có một "công trường ảo" trên bản đồ: ranh giới vùng chấm công, ca làm, tổ đội và vị trí công nhân theo thời gian thực. Nhóm tính năng này gồm 3 phần: khởi tạo công trường ảo, xem bản đồ trực tiếp, thống kê trên bản đồ.

**A. Khởi tạo công trường ảo — trình hướng dẫn 5 bước trên web (W-14)**

1. **Thông tin chung:** mã, tên công trường, chủ đầu tư, địa chỉ, ngày khởi công – hoàn thành, chỉ huy trưởng.
2. **Định vị:** gõ địa chỉ (gợi ý địa chỉ từ dịch vụ bản đồ), thả ghim, hoặc nhập tọa độ. Nhập tọa độ nhận cả WGS84 và VN-2000 (chọn tỉnh để lấy kinh tuyến trục), hệ thống tự đổi sang WGS84.
3. **Vẽ ranh giới:** chọn một trong 4 cách — vẽ đa giác trên nền bản đồ hoặc ảnh flycam của công trường; vẽ hình tròn (tâm + bán kính); nhập file KML/GeoJSON; nhập file DXF ranh giới từ bản vẽ tổng mặt bằng (tọa độ VN-2000). Một công trường có nhiều vùng, mỗi vùng có loại: *Thi công*, *Lán trại*, *Bãi tập kết*. Hiển thị diện tích (ha), chu vi; cảnh báo khi vùng chồng lên công trường khác hoặc lớn bất thường.
4. **Ca và nhân sự:** chọn mẫu ca 4 mốc, tạo tổ đội, gán công nhân (chọn từ danh sách hoặc nhập Excel).
5. **Kiểm tra và kích hoạt:** bấm thử điểm bất kỳ trên bản đồ để xem "trong vùng / ngoài vùng" và khoảng cách; xem lại toàn bộ thông tin; bấm **Kích hoạt** → cấu hình vùng tự đẩy xuống app của công nhân được gán.

**B. Khởi tạo tại hiện trường trên app (M-16):** kỹ sư hoặc chỉ huy đi bộ quanh ranh giới, đứng ở từng góc bấm "Ghi điểm góc" (chỉ nhận khi sai số GPS ≤ 10 m). App nối các điểm thành đa giác nháp, gửi lên web để chỉ huy trưởng hoặc Admin duyệt ở bước 3.

**Lưu phiên bản vùng:** mỗi lần sửa ranh giới tạo phiên bản mới có ngày hiệu lực. Tính lại công ngày cũ luôn dùng ranh giới có hiệu lực tại ngày đó.

**C. Xem bản đồ trực tiếp và thống kê**

| Mã | Tính năng | Mô tả | Ai dùng |
| --- | --- | --- | --- |
| W-15 | Bản đồ toàn bộ công trường | Tất cả công trường trên một bản đồ; mỗi điểm có huy hiệu quân số "có mặt / kế hoạch" và màu theo tỷ lệ có mặt; bấm vào để phóng tới công trường | Ban giám đốc, Admin, kế toán |
| W-16 | Bản đồ trực tiếp một công trường | Lớp ranh giới vùng; điểm công nhân tô màu theo trạng thái (xanh có mặt, xám chưa đến, đỏ rời vị trí, tím mất theo dõi); gom cụm khi nhiều người; cập nhật tức thì không cần tải lại trang | Chỉ huy, Admin |
| W-17 | Bảng thống kê cạnh bản đồ | Có mặt / kế hoạch, chưa đến, đi muộn, rời vị trí, mất theo dõi, nghỉ phép; chia theo tổ, bậc thợ, vai trò (công nhân / kỹ sư); bấm một con số để lọc điểm trên bản đồ | Chỉ huy, Admin |
| W-18 | Thẻ công nhân | Bấm vào điểm → ảnh, tên, tổ, 4 mốc hôm nay, phút vắng mặt, lần cập nhật vị trí cuối, nút gọi | Chỉ huy, Admin |
| W-19 | Lớp bản đồ nhiệt và điểm chấm công | Bật/tắt lớp mật độ người theo khung giờ; lớp điểm chấm công trong ngày (phát hiện điểm chấm ngoài vùng) | Chỉ huy, Admin |
| W-20 | Xem lại một ngày | Thanh trượt thời gian xem vị trí một công nhân trong giờ làm của một ngày; mỗi lần xem ghi nhật ký | Chỉ huy trưởng, Admin |
| M-17 | Bản đồ của tôi | Công nhân bấm "Xem bản đồ" ở màn Hôm nay: ranh giới công trường, vị trí mình, khoảng cách tới vùng | Công nhân |
| M-18 | Bản đồ tổ đội | Tổ trưởng, kỹ sư xem vị trí và trạng thái tổ mình; chỉ huy xem cả công trường kèm số liệu như W-17 rút gọn | Tổ trưởng, kỹ sư, chỉ huy |

**Quy tắc cập nhật vị trí trực tiếp:**

- Chỉ gửi vị trí **trong khung giờ làm của ca** (từ mốc vào đến mốc ra của từng buổi) và ngày có phân công. Ngoài giờ, bản đồ hiện "Ngoài giờ làm", không hiện vị trí.
- Android: dịch vụ chạy nền có thông báo cố định, gửi vị trí mỗi 5 phút hoặc khi di chuyển > 50 m (cấu hình được). iOS: dùng sự kiện vào/ra vùng và thay đổi vị trí đáng kể, nên điểm trên bản đồ thưa hơn Android — bản đồ hiển thị thời điểm cập nhật cuối của từng người.
- Quá 15 phút không có điểm mới trong giờ làm → chuyển xám nhạt "chưa cập nhật"; quá 30 phút → "mất theo dõi" (khớp Mục 4.3).
- Hệ điều hành chỉ theo dõi vùng hình tròn: app đăng ký với hệ điều hành một vòng tròn bao ngoài đa giác, rồi kiểm tra chính xác bằng đa giác khi có điểm GPS. Máy chủ vẫn là nơi quyết định cuối cùng.

### 3.4 Nhập danh sách công nhân từ file (W-21)

Admin và Kế toán/Nhân sự tạo hoặc cập nhật hàng trăm tài khoản công nhân trong một lần bằng file Excel (.xlsx) hoặc CSV UTF-8. Hệ thống nhận diện người theo **số điện thoại**: SĐT chưa có thì tạo mới, đã có thì cập nhật. Mỗi lần nhập là một "lô" có mã riêng, xem trước được và hoàn tác được.

**Cột trong file mẫu** (tải từ nút "Tải file mẫu"; tên cột tiếng Việt, có sẵn ví dụ và ghi chú):

| Cột | Bắt buộc | Quy tắc kiểm tra |
| --- | --- | --- |
| Họ và tên | Có | 2–100 ký tự |
| Số điện thoại | Có | 10 chữ số, bắt đầu bằng 0; tự bỏ khoảng trắng, dấu chấm, +84 → 0; trùng trong cùng file là lỗi |
| PIN ban đầu | Không | Đúng 6 chữ số, không phải dãy dễ đoán (000000, 123456…). Để trống → hệ thống tự sinh. Bắt buộc đổi PIN ở lần đăng nhập đầu |
| Vai trò | Không | Công nhân (mặc định) / Kỹ sư / Tổ trưởng |
| Mã công trường | Có | Phải là công trường đã có trên hệ thống |
| Tổ | Không | Chưa có thì đề xuất tạo mới, admin xác nhận ở bước kiểm tra |
| Bậc thợ | Không | Theo danh mục bậc thợ |
| Đơn giá ngày công (đ) | Có | Số nguyên > 0; cảnh báo nếu lệch quá ±30% so với đơn giá bình quân của bậc thợ |
| Đơn giá áp dụng từ ngày | Không | Mặc định là ngày nhập; không được rơi vào kỳ lương đã chốt |
| Phụ cấp ngày (đ) | Không | Số ≥ 0 |
| Ngày vào làm | Không | dd/mm/yyyy |
| Số CCCD | Không | 12 chữ số; mã hóa ngay khi lưu |
| Ngày sinh, giới tính, địa chỉ, số tài khoản ngân hàng | Không | Số tài khoản mã hóa khi lưu |

**Quy trình 4 bước trên web admin:**

1. **Chọn file:** kéo thả hoặc chọn file (tối đa 2.000 dòng, 5 MB). Chọn chế độ khi SĐT đã tồn tại: *Cập nhật thông tin* hoặc *Bỏ qua dòng đó*.
2. **Ghép cột:** hệ thống tự ghép theo tên cột; admin chỉnh tay nếu file dùng tên khác. Cách ghép được nhớ cho lần sau.
3. **Kiểm tra:** bảng xem trước chia 4 nhóm *Tạo mới / Cập nhật / Lỗi / Bỏ qua*; ô lỗi tô đỏ kèm lý do; dòng cập nhật hiện giá trị cũ → mới. Tải "file lỗi" (chỉ các dòng lỗi + cột lý do) về sửa rồi nhập lại. Chỉ cho nhập khi không còn lỗi, hoặc admin chọn "Nhập các dòng hợp lệ, bỏ dòng lỗi".
4. **Xác nhận nhập:** chạy nền, có thanh tiến trình. Xong thì hiện kết quả và cho chọn gửi tin mời đăng nhập qua SMS/Zalo (kèm PIN tạm, link tải app). Lô nhập hoàn tác được trong 24 giờ: khóa tài khoản vừa tạo, khôi phục giá trị cũ của các dòng cập nhật.

**Quy tắc nghiệp vụ:**

- Cập nhật không ghi đè bằng ô trống: ô để trống giữ nguyên giá trị đang có.
- Đổi đơn giá tạo bản ghi đơn giá mới có ngày hiệu lực, không sửa lịch sử; tiền công các ngày trước đó giữ nguyên.
- Công nhân đã có tài khoản thì không đổi PIN qua file; đặt lại PIN làm riêng từng người.
- Mỗi thay đổi ghi nhật ký kèm mã lô nhập. Chỉ Admin và Kế toán/Nhân sự được nhập; cột đơn giá, phụ cấp chỉ có hiệu lực khi người nhập có quyền sửa đơn giá.
- Có nút "Xuất danh sách hiện có theo mẫu" để sửa hàng loạt rồi nhập lại.

**Bảo mật cho cột PIN:** PIN được băm Argon2 ngay khi đọc file, không lưu dạng chữ ở bất kỳ đâu. File gốc lưu tạm, tự xóa sau khi nhập xong hoặc sau 24 giờ. PIN do hệ thống tự sinh chỉ xuất hiện một lần: trong tin SMS/Zalo gửi công nhân, hoặc trong file kết quả tải về một lần. Khuyến nghị để trống cột PIN cho hệ thống tự sinh, tránh file chứa mật khẩu bị chuyển tay qua Zalo/email.

## 4. Quy tắc nghiệp vụ chấm công, tính công, tính tiền

Toàn bộ số giờ, ngưỡng dưới đây là **giá trị mặc định có thể cấu hình** trên web admin (W-03), không được viết cứng trong code. Giờ hệ thống lấy theo máy chủ, múi giờ Asia/Ho\_Chi\_Minh; giờ trên điện thoại chỉ dùng để đối chiếu.

### 4.1 Bốn mốc chấm công

| Mốc | Giờ chuẩn | Khung nhận chấm | Đi muộn / về sớm |
| --- | --- | --- | --- |
| Vào sáng | 07:00 | 06:00 – 09:00 | Sau 07:10 là muộn |
| Ra trưa | 11:00 | 10:30 – 12:30 | Trước 10:55 là về sớm |
| Vào chiều | 13:00 | 12:00 – 15:00 | Sau 13:10 là muộn |
| Ra chiều | 17:00 | 16:30 – 22:00 | Trước 16:55 là về sớm; sau 17:30 tính tăng ca nếu có lệnh |

### 4.2 Vùng GPS và cách nhận chấm

- Mỗi công trường có 1 hoặc nhiều vùng: hình tròn (tâm + bán kính, mặc định 150 m) hoặc đa giác vẽ theo ranh giới công trường. Lưu dạng hình học PostGIS.
- Một điểm GPS hợp lệ khi: sai số (accuracy) ≤ 50 m; không phải vị trí giả lập; thời điểm lấy cách thời điểm gửi ≤ 2 phút.
- Điều kiện "trong vùng": khoảng cách từ điểm tới vùng ≤ sai số cho phép (mặc định 30 m) để bù sai số GPS ở mép công trường.
- **Chấm tự động:** app đăng ký geofence với hệ điều hành; khi có sự kiện vào/ra vùng trong khung nhận chấm, app lấy thêm 1 điểm GPS chính xác cao rồi gửi lên. Máy chủ là nơi quyết định hợp lệ, không phải app.
- **Chấm 1 chạm:** nếu tới giữa khung mà chưa có chấm tự động, app nhắc bằng thông báo; công nhân bấm nút, app lấy GPS + selfie gửi lên.
- Nhiều lần chấm trong cùng một khung: vào lấy lần sớm nhất, ra lấy lần muộn nhất.
- Chấm ngoài vùng: vẫn lưu nhưng gắn cờ "ngoài vùng", ngày đó chuyển sang cần giải trình.

### 4.3 Cảnh báo rời vị trí

1. Trong giờ làm (giữa vào sáng – ra trưa, vào chiều – ra chiều), app theo dõi sự kiện ra khỏi vùng.
2. Ra khỏi vùng → mở một "đoạn vắng mặt", ghi giờ bắt đầu.
3. Sau 15 phút chưa quay lại → thông báo cho công nhân ("Bạn đang ngoài công trường").
4. Sau 30 phút → thông báo cho tổ trưởng và chỉ huy trưởng; hiển thị đỏ trên bảng điều khiển W-01.
5. Quay lại vùng → đóng đoạn vắng mặt, ghi tổng phút vắng.
6. Tổng vắng mặt trong ngày > 60 phút → ngày đó cần giải trình; nếu không được duyệt thì trừ công theo tỷ lệ phút vắng (làm tròn 0,125 công = 1 giờ).
7. Điện thoại tắt GPS hoặc mất tín hiệu > 30 phút trong giờ làm → gắn cờ "mất theo dõi", không tự trừ công nhưng báo chỉ huy.

### 4.4 Tính công một ngày

- Buổi sáng đủ cặp vào – ra hợp lệ = 0,5 công; buổi chiều = 0,5 công. Thiếu một mốc trong cặp = buổi đó "chờ giải trình", tạm tính 0.
- Đi muộn / về sớm trong dung sai: không trừ. Vượt dung sai: ghi số phút muộn để báo cáo; có trừ tiền hay không do cấu hình phạt (mặc định không trừ).
- Tăng ca: chỉ tính khi có lệnh tăng ca được duyệt trước (hoặc duyệt sau qua giải trình) và có chấm ra sau giờ bắt đầu tăng ca. Đơn vị: giờ, làm tròn xuống 30 phút.
- Hệ số tăng ca mặc định theo Bộ luật Lao động 2019: ngày thường 150%, ngày nghỉ hằng tuần 200%, ngày lễ tết 300%. Cho phép sửa theo chính sách công ty.
- Ngày nghỉ phép có lương được duyệt = 1 công (hoặc 0,5 nếu nghỉ nửa ngày). Nghỉ không lương = 0.
- Ngày lễ trong danh mục W-07: công nhân hưởng lương ngày lễ = 1 công nếu thuộc diện hưởng (cấu hình theo loại hợp đồng); đi làm ngày lễ tính thêm tăng ca 300%.
- Ký hiệu trên bảng công: X (đủ công), X/2 (nửa công), P (phép), L (lễ), KL (nghỉ không lương), V (vắng không phép), ? (chờ giải trình), TC (giờ tăng ca, cột riêng).

### 4.5 Danh mục ngày lễ khởi tạo

Nạp sẵn 11 ngày nghỉ lễ, tết theo Điều 112 Bộ luật Lao động 2019: Tết Dương lịch 1 ngày, Tết Âm lịch 5 ngày, Giỗ Tổ Hùng Vương 1 ngày (10/3 âm lịch), 30/4, 1/5, Quốc khánh 2 ngày. Ngày cụ thể theo âm lịch và lịch nghỉ bù do Admin cập nhật mỗi năm theo thông báo của Bộ Nội vụ; hệ thống chỉ đề xuất, không tự quy đổi âm lịch rồi chốt.

### 4.6 Giải trình và xin nghỉ

- Lý do giải trình có sẵn: quên chấm, điện thoại hết pin/hỏng, mất GPS, đi công tác ngoài công trường, đi mua vật tư theo lệnh, khác (ghi rõ).
- Hạn gửi giải trình: trong 3 ngày kể từ ngày phát sinh; quá hạn phải do chỉ huy trưởng mở lại.
- Luồng duyệt: tổ trưởng/kỹ sư xác nhận cấp 1 (không bắt buộc, tối đa 24 giờ) → chỉ huy trưởng duyệt cuối. Duyệt xong hệ thống tính lại công ngày đó.
- Xin nghỉ: gửi trước tối thiểu 1 ngày (trừ nghỉ đột xuất có lý do); loại nghỉ: phép năm, ốm, việc riêng có lương, không lương. Theo dõi số ngày phép còn lại.

### 4.7 Tự động xác nhận công

1. 23:30 mỗi ngày, tác vụ nền tính công cho từng người, từng ngày.
2. Ngày đủ 4 mốc hợp lệ, không có cờ bất thường → trạng thái "Tự xác nhận".
3. Ngày có bất thường (thiếu mốc, ngoài vùng, vắng > 60 phút, mất theo dõi) → "Chờ giải trình", thông báo công nhân lúc 07:00 sáng hôm sau.
4. Tổ trưởng/chỉ huy có 48 giờ để phản đối ngày "Tự xác nhận"; hết hạn → "Đã xác nhận".
5. Ngày 1 hàng tháng (cấu hình được), chỉ huy trưởng chốt bảng công tháng trước; sau khi chốt chỉ sửa được bằng lệnh mở chốt có ghi lý do.

### 4.8 Tiền công

```latex
\text{Tiền công tháng} = \text{Đơn giá ngày} \times \text{Số công} + \sum (\text{Đơn giá giờ} \times \text{Giờ TC} \times \text{Hệ số}) + \text{Phụ cấp} - \text{Tạm ứng} - \text{Khấu trừ}
```

Đơn giá giờ = Đơn giá ngày / 8. Đơn giá lưu theo người và có hiệu lực từ ngày (lịch sử đơn giá), để tháng có đổi giá vẫn tính đúng từng đoạn. Bản MVP chỉ tính tiền công gộp; thuế TNCN, BHXH là cột nhập tay hoặc để Giai đoạn 2.

## 5. Lựa chọn công nghệ và kiến trúc

Chọn một ngôn ngữ duy nhất là TypeScript cho cả mobile, web và backend: Agent viết code nhanh hơn, dùng chung kiểu dữ liệu và schema kiểm tra giữa 3 phần, giảm lỗi lệch API. Phiên bản ghi dưới đây là bản ổn định mới nhất tại thời điểm 12/2026; Agent chạy lệnh tạo dự án với `@latest` và ghi lại phiên bản thực tế vào README.

| Lớp | Công nghệ chọn | Lý do |
| --- | --- | --- |
| Mobile | Expo SDK 58 (React Native 0.88), Expo Router, TypeScript | Một mã nguồn cho Android + iOS; build và nộp store qua EAS; cập nhật nóng (EAS Update) không cần duyệt store |
| Định vị nền | expo-location (geofencing + background location) + expo-task-manager | Nhận sự kiện vào/ra vùng khi app đóng |
| Giao diện mobile | NativeWind (Tailwind cho RN) + bộ component tự xây, icon Lucide | Nhanh, đồng bộ phong cách với web |
| Dữ liệu mobile | TanStack Query, Zustand, expo-sqlite (hàng đợi offline), expo-secure-store (token) | Chạy được khi mất mạng, đồng bộ lại sau |
| Web admin | Next.js 16 (App Router, React 19), Tailwind CSS 4, shadcn/ui, TanStack Table | Chuẩn phổ biến nhất, nhiều component sẵn cho bảng lớn |
| Bản đồ | Bản đồ miễn phí OpenStreetMap: MapLibre GL JS + terra-draw (vẽ vùng) trên web; MapLibre React Native trên mobile; nền OpenFreeMap → tự host Protomaps; tìm địa chỉ bằng Photon; Turf.js (tính diện tích, điểm trong vùng), proj4 (đổi VN-2000 → WGS84) | Không phí theo lượt, không API key; tự host được toàn bộ (xem Mục 5.1) |
| Backend API | NestJS 12 (Node.js 24 LTS), REST + OpenAPI | Cấu trúc module rõ, phù hợp Agent sinh code theo khuôn |
| Kiểm tra dữ liệu | Zod, dùng chung qua gói `packages/shared` | Một schema cho app, web, API |
| CSDL | PostgreSQL 17 + PostGIS, Prisma ORM 8 | PostGIS tính điểm trong vùng, khoảng cách chính xác |
| Hàng đợi, lịch chạy | Redis (Valkey) + BullMQ | Tính công đêm, tự xác nhận, gửi cảnh báo |
| Lưu file | Lưu trữ tương thích S3 (MinIO tự host), mã hóa phía máy chủ | CCCD, hợp đồng, selfie; link xem có hạn 5 phút |
| Thông báo đẩy | Expo Notifications (FCM + APNs); Zalo ZNS/SMS cho OTP | Một API cho cả 2 nền tảng |
| Xuất file | ExcelJS (bảng công, bảng lương theo mẫu), PDF bằng render HTML | Giữ đúng mẫu biểu công ty |
| Xác thực | JWT truy cập 15 phút + refresh token xoay vòng, PIN băm Argon2 | Đơn giản cho công nhân, đủ an toàn |
| Hạ tầng | Docker Compose trên VPS đặt tại Việt Nam, Caddy (HTTPS tự động), sao lưu CSDL hằng ngày | Dữ liệu cá nhân lưu trong nước, chi phí thấp |
| Mã nguồn, CI/CD | Monorepo pnpm + Turborepo; GitHub Actions; EAS Build/Submit | Một kho, kiểm thử tự động mỗi lần đẩy code |
| Giám sát | Sentry (lỗi app, web, API), nhật ký JSON | Bắt lỗi trên máy công nhân |
| Thời gian thực | WebSocket (NestJS Gateway + Socket.IO, Redis adapter) | Đẩy vị trí, trạng thái công nhân lên bản đồ admin tức thì |

&#91;embedded content: Kiến trúc hệ thống · 2 ứng dụng, 1 API, 4 dịch vụ nền\]

App và web không tự quyết định công: mọi kiểm tra trong vùng, tính công, duyệt đều nằm ở API, nên sửa quy tắc chỉ cần sửa một chỗ.

**Cấu trúc monorepo:**

```
cong-truong-ao/
  apps/mobile      # Expo app
  apps/admin       # Next.js web admin
  apps/api         # NestJS API + worker BullMQ
  packages/shared  # Zod schema, kiểu dữ liệu, hằng số, hàm tính công thuần
  packages/ui      # token màu, chữ dùng chung
  infra/           # docker-compose, Caddyfile, script sao lưu
```

Hàm tính công (Mục 4.4) viết dạng hàm thuần trong `packages/shared`, có unit test đầy đủ, để API và web cùng gọi một logic.

### 5.1 Dịch vụ bản đồ miễn phí

Toàn bộ phần bản đồ dùng **dữ liệu OpenStreetMap và phần mềm mã nguồn mở**: không trả phí theo lượt dùng, không cần API key. Chi phí duy nhất là máy chủ khi tự host. Giai đoạn thử dùng dịch vụ công cộng miễn phí; trước khi phát hành chuyển sang tự host để không phụ thuộc bên ngoài.

| Thành phần | Giai đoạn thử (GĐ1–GĐ3) | Chạy chính thức (từ GĐ4) | Ghi chú |
| --- | --- | --- | --- |
| Thư viện hiển thị | MapLibre GL JS (web), MapLibre React Native (app) | Giữ nguyên | Mã nguồn mở, dùng chung chuẩn style |
| Nền bản đồ | [OpenFreeMap](https://openfreemap.org) công cộng, style "liberty" | Tự host [Protomaps](https://protomaps.com): cắt file PMTiles khu vực Việt Nam từ bản planet tải miễn phí, đặt trên MinIO của hệ thống | OpenFreeMap không giới hạn lượt xem, không đăng ký, không API key, nhưng cung cấp "as-is", không cam kết |
| Tìm địa chỉ, địa chỉ từ tọa độ | [Photon](https://github.com/komoot/photon) công cộng (photon.komoot.io), giới hạn 1 lượt/giây | Tự host Photon với dữ liệu OSM Việt Nam trên VPS | Nominatim công cộng chỉ cho tối đa 1 lượt/giây tính chung cho cả ứng dụng, không dùng cho chạy thật |
| Đổi tọa độ VN-2000 | proj4 chạy trong hệ thống | Giữ nguyên | Không gọi dịch vụ ngoài |
| Nền ảnh để vẽ ranh giới | Ảnh flycam/orthophoto của công trường tải lên làm lớp phủ (GeoTIFF) | Giữ nguyên | Thay ảnh vệ tinh trả phí; ảnh mới và chi tiết hơn. Không có flycam thì vẽ trên nền bản đồ hoặc nhập DXF/KML |

Nguồn: [OpenFreeMap](https://openfreemap.org), [Điều khoản OpenFreeMap](https://openfreemap.org/tos/), [Protomaps](https://protomaps.com), [Protomaps – tải bản đồ nền](https://docs.protomaps.com/basemaps/downloads), [Photon](https://github.com/komoot/photon), [Chính sách Nominatim](https://wiki.openstreetmap.org/wiki/Nominatim).

**Lưu ý khi dùng bản đồ OpenStreetMap:**

- Phải ghi nguồn "© OpenStreetMap contributors" ở góc bản đồ (style của OpenFreeMap đã có sẵn).
- Đường nhỏ ở vùng ven có thể thiếu trên nền bản đồ. Việc này không ảnh hưởng chấm công, vì vùng chấm công do mình vẽ và lưu trong CSDL riêng.
- **Cần kiểm tra trước khi phát hành:** nền bản đồ thể hiện đúng chủ quyền biển đảo Việt Nam (Hoàng Sa, Trường Sa). Khi tự host bằng Protomaps, mình chủ động sửa style, nhãn và ranh giới được — đây là một lý do nữa để tự host.
- Tìm địa chỉ chỉ dùng ở màn khởi tạo công trường (lượng nhỏ). Không gọi "địa chỉ từ tọa độ" cho từng điểm GPS của công nhân.

**Cách kết nối (giao cho Agent):**

1. Tạo gói `packages/map` với lớp trung gian `MapProvider`, đọc 2 biến môi trường: `MAP_STYLE_URL` (mặc định style OpenFreeMap) và `GEOCODER_URL` (mặc định Photon công cộng). App và web chỉ gọi lớp này.
2. Tìm địa chỉ đi qua API của hệ thống (`/geo/*`): lưu đệm Redis 30 ngày, hàng đợi giới hạn 1 lượt/giây khi còn dùng dịch vụ công cộng, gửi User-Agent riêng của ứng dụng.
3. GĐ4: thêm vào Docker Compose 2 dịch vụ — Photon (dữ liệu Việt Nam) và file PMTiles Việt Nam cắt bằng lệnh `pmtiles extract`, phục vụ qua MinIO/Caddy. Chỉ đổi biến môi trường, không sửa code. Cập nhật dữ liệu bản đồ hằng quý.
4. Lớp ảnh flycam: tải GeoTIFF lên → tác vụ nền cắt thành ô ảnh (GDAL) → hiển thị phủ lên nền ở màn vẽ ranh giới và bản đồ trực tiếp.
5. App lưu sẵn vùng bản đồ quanh công trường trên máy (bản đồ offline của MapLibre) để dùng được nơi sóng yếu.

## 6. Thiết kế dữ liệu

Dữ liệu tách 2 tầng: **sự kiện thô** (chấm công, vị trí — chỉ thêm, không sửa, không xóa) và **kết quả tính** (công ngày, bảng công — tính lại được bất cứ lúc nào từ sự kiện thô + giải trình đã duyệt). Khóa chính dùng UUID v7; mọi bảng có `created_at`, `updated_at`; thời gian lưu `timestamptz`.

| Bảng | Trường chính | Ghi chú |
| --- | --- | --- |
| companies | name, tax\_code, settings (json) | MVP 1 bản ghi, sẵn cho đa công ty |
| sites | company\_id, code, name, address, status, start\_date, end\_date | Công trường |
| site\_zones | site\_id, shape (geography Polygon), center, radius\_m, tolerance\_m | Vùng GPS, index GiST |
| shift\_templates | name, am\_in, am\_out, pm\_in, pm\_out, windows (json), late\_tolerance\_min, ot\_start | Mẫu ca 4 mốc |
| teams | site\_id, name, leader\_user\_id | Tổ đội |
| users | phone, full\_name, role, pin\_hash, status, avatar\_key | Mọi người dùng |
| worker\_profiles | user\_id, dob, gender, address, trade (bậc thợ), bank\_account\_enc, emergency\_contact | Thông tin nhân sự |
| assignments | user\_id, site\_id, team\_id, shift\_template\_id, from\_date, to\_date | Gán người – công trường theo thời gian |
| devices | user\_id, device\_id, platform, push\_token, bound\_at, revoked\_at | 1 thiết bị hoạt động/người |
| attendance\_events | user\_id, site\_id, slot (AM\_IN/AM\_OUT/PM\_IN/PM\_OUT), source (AUTO/TAP/ADMIN), device\_time, server\_time, location (geography Point), accuracy\_m, is\_mocked, in\_zone, distance\_m, selfie\_key, client\_event\_id | Sự kiện thô; `client_event_id` duy nhất để chống gửi trùng khi offline |
| presence\_gaps | user\_id, date, left\_at, returned\_at, minutes, reason\_flag | Đoạn rời vị trí / mất theo dõi |
| attendance\_days | user\_id, date, site\_id, am\_units, pm\_units, ot\_hours, late\_min, early\_min, symbol, status (AUTO\_OK/NEED\_EXPLAIN/CONFIRMED/LOCKED), flags (json) | Kết quả tính công ngày |
| explanations | user\_id, date, slot, reason\_code, note, attachments, status, level1\_by, approved\_by, decided\_at | Giải trình |
| leave\_requests | user\_id, from\_date, to\_date, half\_day, leave\_type, reason, status, approved\_by | Xin nghỉ |
| leave\_balances | user\_id, year, entitled\_days, used\_days | Phép năm |
| holidays | date, name, type (HOLIDAY/COMPENSATORY/MAKEUP\_WORKDAY), scope\_site\_id | Ngày lễ |
| ot\_orders | site\_id, team\_id, date, from\_time, to\_time, approved\_by | Lệnh tăng ca |
| wage\_rates | user\_id, daily\_rate, effective\_from, allowances (json) | Lịch sử đơn giá |
| payroll\_periods | site\_id, month, status (OPEN/LOCKED/PAID), locked\_by | Kỳ lương |
| payroll\_lines | period\_id, user\_id, work\_units, ot\_amount, allowance, advance, deduction, total | Phiếu lương |
| advances | user\_id, date, amount, note | Tạm ứng |
| documents | user\_id, type (CCCD\_FRONT/CCCD\_BACK/CONTRACT/OTHER), file\_key, id\_number\_enc, issued\_date, expiry\_date, contract\_no, contract\_type | Hồ sơ; số CCCD mã hóa cấp trường |
| consents | user\_id, purpose, version, accepted\_at | Đồng ý xử lý dữ liệu cá nhân |
| notifications | user\_id, type, title, body, data, read\_at | Thông báo |
| audit\_logs | actor\_id, action, entity, entity\_id, before, after, ip, at | Nhật ký, chỉ thêm |

Chỉ mục cần có: `attendance_events (user_id, server_time)`, `attendance_days (site_id, date)`, GiST trên `site_zones.shape`. Dữ liệu vị trí thô và selfie giữ 13 tháng rồi tự xóa (cấu hình được); `attendance_days` và bảng lương giữ lâu dài phục vụ quyết toán.

**Bổ sung cho bản đồ công trường ảo:**

| Bảng | Trường chính | Ghi chú |
| --- | --- | --- |
| site\_zones (thêm trường) | zone\_type (WORK/CAMP/YARD), version, effective\_from, effective\_to, source (DRAW/CIRCLE/KML/GEOJSON/DXF/WALK), area\_m2, perimeter\_m, status (DRAFT/ACTIVE) | Phiên bản ranh giới theo ngày hiệu lực |
| site\_setup\_drafts | site\_id, step, payload (json), created\_by | Lưu nháp trình khởi tạo 5 bước |
| worker\_locations | user\_id (khóa chính), site\_id, location (geography Point), accuracy\_m, in\_zone, status, battery\_pct, updated\_at | Vị trí mới nhất, 1 dòng/người, phục vụ bản đồ trực tiếp |
| location\_pings | user\_id, site\_id, at, location, accuracy\_m, speed, in\_zone | Lịch sử vị trí trong giờ làm; chia phân vùng theo tháng; tự xóa sau 30 ngày |
| geo\_cache | query\_hash, provider, result (json), expires\_at | Lưu đệm kết quả tìm địa chỉ (hoặc đặt trong Redis) |

**Bổ sung cho nhập danh sách từ file:**

| Bảng | Trường chính | Ghi chú |
| --- | --- | --- |
| import\_batches | code, type (WORKERS), file\_key, uploaded\_by, status (UPLOADED/MAPPED/VALIDATED/COMMITTED/ROLLED\_BACK/FAILED), mapping (json), on\_duplicate (UPDATE/SKIP), counts (json), committed\_at, rollback\_until | Một lô nhập; file gốc xóa sau khi nhập |
| import\_rows | batch\_id, row\_no, data\_enc (json mã hóa), action (CREATE/UPDATE/SKIP/ERROR), errors (json), before (json), entity\_id | Từng dòng: dùng cho xem trước, file lỗi và hoàn tác |
| users (thêm trường) | must\_change\_pin, created\_by\_batch\_id | Bắt đổi PIN lần đầu; truy vết lô tạo |

## 7. API chính

REST, tiền tố `/api/v1`, JSON, tài liệu OpenAPI sinh tự động tại `/api/docs`. Lỗi trả về có `code` máy đọc được và `message` tiếng Việt để app hiển thị thẳng.

| Nhóm | Endpoint | Dùng cho |
| --- | --- | --- |
| Xác thực | POST /auth/otp/request, POST /auth/otp/verify, POST /auth/login (phone + PIN), POST /auth/refresh, POST /auth/logout | Mobile, web |
| Thiết bị | POST /devices/bind, PUT /devices/push-token | Mobile |
| Hôm nay | GET /me/today (ca, vùng GPS của công trường, 4 mốc, trạng thái) | Mobile |
| Chấm công | POST /attendance/events (nhận mảng, idempotent theo client\_event\_id), POST /attendance/presence (sự kiện ra/vào vùng), POST /uploads/selfie-url | Mobile |
| Lịch công | GET /me/attendance?month=2026-12, GET /me/payslips?month= | Mobile |
| Giải trình, nghỉ | POST /explanations, GET /me/explanations, POST /leave-requests, GET /me/leave-requests | Mobile |
| Quân số | GET /sites/:id/live (có mặt, chưa đến, rời vị trí), GET /teams/:id/live | Mobile tổ trưởng, web |
| Duyệt | GET /approvals?type=&site=, POST /approvals/:id/approve, POST /approvals/:id/reject, POST /approvals/bulk | Mobile tổ trưởng, web |
| Danh mục | CRUD /sites, /sites/:id/zones, /shift-templates, /teams, /users, /assignments, /holidays, /ot-orders, /wage-rates, /advances | Web |
| Hồ sơ | POST /documents (trả về link tải lên có hạn), GET /documents/:id/view-url (ghi nhật ký), GET /documents/expiring?days=30 | Web |
| Bảng công | GET /timesheets?site=&month=, PATCH /attendance-days/:id (bắt buộc lý do), POST /timesheets/lock, POST /timesheets/unlock | Web |
| Lương | POST /payroll/periods/:id/calculate, GET /payroll/periods/:id/lines | Web |
| Xuất file | POST /exports/timesheet, POST /exports/payroll (tác vụ nền, trả job\_id), GET /exports/:jobId | Web |
| Thông báo | POST /notifications/broadcast, GET /me/notifications | Web, mobile |
| Nhật ký | GET /audit-logs?entity=&actor= | Web |

**Tác vụ nền (BullMQ):** `compute-day` (khi có sự kiện mới và lúc 23:30), `auto-confirm` (mỗi giờ, chuyển AUTO\_OK quá 48 giờ sang CONFIRMED), `presence-alert` (kiểm tra đoạn vắng mặt mỗi 5 phút), `remind-slot` (nhắc chấm công giữa khung), `contract-expiry` (hằng ngày 08:00), `retention-purge` (hằng tuần), `export` (sinh file).

**API bản đồ công trường ảo:**

| Nhóm | Endpoint | Dùng cho |
| --- | --- | --- |
| Khởi tạo | POST /sites/setup (tạo nháp), PATCH /sites/setup/:id (lưu từng bước), POST /sites/:id/zones/import (KML, GeoJSON, DXF + hệ tọa độ), POST /sites/:id/zones/walk (điểm góc từ app), POST /sites/:id/zones/check-point, POST /sites/:id/activate | Web, app kỹ sư |
| Địa chỉ | GET /geo/autocomplete?q=, GET /geo/reverse?lat=&lng=, POST /geo/convert (VN-2000 → WGS84) | Web, app |
| Vị trí | POST /location/pings (nhận mảng, chỉ nhận trong giờ làm) | App |
| Bản đồ | GET /map/overview (mọi công trường + quân số), GET /map/sites/:id/workers (vị trí mới nhất + trạng thái), GET /map/sites/:id/stats?groupBy=team\|trade\|role, GET /map/sites/:id/heatmap?from=&to=, GET /map/users/:id/day?date= (xem lại, ghi nhật ký) | Web, app chỉ huy/tổ trưởng |
| Thời gian thực | WebSocket `/realtime`, phòng theo công trường; sự kiện `worker.position`, `worker.status`, `site.stats` (gộp, tối đa 1 lần/2 giây mỗi công trường) | Web, app chỉ huy |

Mỗi kết nối WebSocket kiểm tra quyền như REST: tổ trưởng chỉ vào được phòng tổ mình, chỉ huy chỉ vào công trường được giao.

**API nhập danh sách công nhân:** GET /imports/workers/template (file mẫu), POST /imports/workers (tải file lên, trả mã lô), PATCH /imports/:id/mapping (ghép cột), POST /imports/:id/validate, GET /imports/:id/rows?action=ERROR (xem trước, phân trang), GET /imports/:id/error-file, POST /imports/:id/commit (chạy nền BullMQ, tùy chọn gửi tin mời), POST /imports/:id/rollback (trong 24 giờ), GET /workers/export (xuất danh sách theo mẫu).

## 8. Thiết kế giao diện

Nguyên tắc cho app công nhân: **nhìn 1 giây là biết hôm nay đã chấm chưa**. Người dùng đeo găng, tay bẩn, đứng ngoài nắng, nhiều người ít dùng smartphone — nên ưu tiên chữ to, màu tương phản cao, biểu tượng kèm chữ, không dùng thao tác vuốt ẩn.

### 8.1 Quy chuẩn hình ảnh

- Chữ: Be Vietnam Pro (hỗ trợ đầy đủ tiếng Việt); nội dung tối thiểu 17 pt, tiêu đề 24–32 pt; tôn trọng cài đặt cỡ chữ của máy.
- Vùng bấm tối thiểu 56 × 56 pt; nút chính cao 64 pt, rộng hết màn hình.
- Màu: xanh công trường làm màu chính; xanh lá = đã chấm/đủ công, cam = cần xử lý, đỏ = ngoài công trường/vắng. Mọi trạng thái có thêm biểu tượng và chữ, không chỉ dựa vào màu. Đạt độ tương phản WCAG AA.
- Giao diện sáng mặc định (đọc tốt ngoài nắng), có chế độ tối.
- Rung + âm báo ngắn khi chấm công thành công.
- Ngôn ngữ đời thường: "Vào ca sáng", "Ra về trưa"; không dùng từ kỹ thuật như "geofence", "đồng bộ".

### 8.2 App mobile — 4 tab dưới cùng

1. **Hôm nay:** đầu trang là tên + công trường; giữa là vòng trạng thái lớn ("Đang ở công trường" xanh / "Cách công trường 1,2 km" đỏ); dưới là 4 ô mốc xếp 2 × 2 có giờ đã chấm hoặc "chưa"; cuối là nút lớn "CHẤM CÔNG" chỉ sáng khi đang trong khung giờ.
2. **Công của tôi:** lịch tháng tô màu; chạm vào ngày → chi tiết 4 mốc + nút "Giải trình" nếu cần; trên cùng là tổng công, giờ tăng ca, tiền công tạm tính.
3. **Đơn từ:** 2 nút lớn "Xin nghỉ" và "Giải trình công"; danh sách đơn đã gửi kèm trạng thái. Biểu mẫu tối đa 3 bước, cho phép ghi âm thay gõ chữ.
4. **Tôi:** hồ sơ, hợp đồng, đổi PIN, kiểm tra quyền vị trí, gọi tổ trưởng/chỉ huy, đăng xuất.

Tổ trưởng và kỹ sư có thêm tab **Tổ của tôi** (quân số trực tiếp, hàng chờ xác nhận).

### 8.3 Web admin

- Thanh bên trái: Tổng quan · Công trường · Nhân sự · Bảng công · Duyệt đơn · Lương · Hồ sơ · Ngày lễ · Thông báo · Cài đặt. Bộ chọn công trường cố định trên thanh đầu.
- Tổng quan: 4 thẻ số (có mặt / kế hoạch, đi muộn, vắng, đang rời vị trí), bản đồ điểm chấm công, danh sách việc chờ duyệt.
- Bảng công: lưới người × ngày cố định cột tên, ô hiển ký hiệu công, di chuột xem 4 mốc, chạm mở ngăn chi tiết bên phải; giao diện giống mẫu bảng chấm công giấy quen thuộc.
- Mọi danh sách có tìm kiếm, lọc, sắp xếp, xuất Excel.

**Việc trước khi code giao diện:** Agent dựng mockup các màn chính (Hôm nay, Lịch công, Xin nghỉ, Tổng quan, Bảng công) để anh duyệt, rồi mới viết code.

## 9. Bảo mật, chống gian lận, dữ liệu cá nhân

Hệ thống xử lý 3 loại dữ liệu nhạy cảm: vị trí, ảnh khuôn mặt, CCCD. Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP có hiệu lực từ 01/01/2026, có điều riêng (Điều 31) cho dữ liệu vị trí và sinh trắc học, nên phần này là yêu cầu bắt buộc, không phải tùy chọn.

### 9.1 Chống chấm công gian lận

- Phát hiện vị trí giả (Android: cờ mock location; iOS: cờ simulated location) → từ chối, ghi nhật ký, báo chỉ huy.
- Phát hiện máy root/jailbreak, máy ảo → cảnh báo, đánh dấu mọi lần chấm của máy đó.
- Mỗi tài khoản gắn 1 thiết bị; đổi máy phải do Admin mở. Một thiết bị không dùng cho 2 tài khoản → chặn chấm hộ.
- Giờ chấm lấy theo máy chủ; sự kiện offline có độ lệch giờ máy > 5 phút → gắn cờ.
- Phát hiện "nhảy vị trí" bất thường (tốc độ di chuyển > 150 km/h giữa 2 điểm) → gắn cờ.
- Selfie kèm chấm 1 chạm; Giai đoạn 2 thêm so khớp khuôn mặt + kiểm tra người thật.
- Tuỳ chọn Giai đoạn 2: mã QR động đặt tại cổng công trường làm yếu tố xác nhận thứ hai.

### 9.2 Bảo mật hệ thống

- HTTPS bắt buộc; token lưu trong Keychain/Keystore; PIN băm Argon2, khóa 15 phút sau 5 lần sai.
- Web admin: mật khẩu mạnh + xác thực 2 bước (TOTP) cho vai trò Chỉ huy, Kế toán, Admin.
- Kiểm tra quyền ở tầng API theo vai trò + phạm vi công trường, không tin vào ẩn/hiện nút ở giao diện.
- File CCCD, hợp đồng, selfie lưu bucket riêng tư, mã hóa; chỉ mở qua link ký sẵn 5 phút; mỗi lần mở ghi `audit_logs`.
- Số CCCD, số tài khoản ngân hàng mã hóa cấp trường (AES-256-GCM), khóa lưu ngoài CSDL.
- Giới hạn tần suất gọi API (OTP, đăng nhập); sao lưu CSDL hằng ngày, giữ 30 bản, thử khôi phục mỗi quý.

### 9.3 Tuân thủ dữ liệu cá nhân

- Màn đồng ý lần đầu đăng nhập: nêu rõ thu thập vị trí **chỉ trong khung giờ làm việc**, mục đích chấm công, thời hạn lưu; lưu bản đồng ý vào bảng `consents`.
- App không theo dõi vị trí ngoài giờ làm, ngày nghỉ, sau khi ra ca. Đây vừa là yêu cầu pháp lý vừa giúp tiết kiệm pin.
- Công nhân xem được dữ liệu của mình; yêu cầu xóa xử lý theo quy trình có ghi nhận.
- Máy chủ, bản sao lưu đặt tại Việt Nam.
- **Cần xác nhận với pháp chế công ty:** hồ sơ đánh giá tác động xử lý dữ liệu cá nhân theo Nghị định 356/2025, và điều khoản chấm công bằng GPS trong hợp đồng lao động/nội quy.

**Riêng bản đồ trực tiếp:**

- Chỉ thu vị trí trong khung giờ làm của ca; màn đồng ý ghi rõ tần suất gửi vị trí và ai được xem.
- Phân quyền xem: công nhân chỉ thấy mình; tổ trưởng thấy tổ; chỉ huy thấy công trường được giao; Ban giám đốc xem tổng quan số liệu, không xem điểm cá nhân nếu không được cấp quyền.
- Lịch sử vị trí (`location_pings`) giữ 30 ngày; mỗi lần mở "Xem lại một ngày" (W-20) ghi nhật ký.
- Công nhân luôn thấy biểu tượng "Đang chia sẻ vị trí" khi app đang gửi vị trí.

## 10. Lộ trình triển khai cho Agent

MVP làm trong 12 tuần, chia 6 giai đoạn; mỗi giai đoạn giao cho Agent một lượt và chỉ chuyển tiếp khi đạt đầu ra. Mốc G1 là điểm kiểm tra quan trọng nhất: nếu chấm công tự động không ổn trên máy thật, phải xử lý xong mới làm tiếp các phần sau.

&#91;embedded content: Lộ trình MVP · 6 giai đoạn, 2 mốc duyệt\]

### GĐ0 · Nền móng (tuần 1)

- [ ] Tạo monorepo theo cấu trúc Mục 5; pnpm, Turborepo, ESLint, Prettier, TypeScript strict.
- [ ] Docker Compose: PostgreSQL 17 + PostGIS, Redis, MinIO; Prisma schema theo Mục 6 + migration + dữ liệu mẫu (1 công trường, 2 tổ, 20 công nhân).
- [ ] API: xác thực OTP + PIN, JWT, phân quyền vai trò + phạm vi công trường, ghi audit log.
- [ ] Khung app Expo (đăng nhập, 4 tab rỗng) và khung web Next.js (đăng nhập, thanh bên).
- [ ] GitHub Actions: lint, typecheck, test; EAS Build bản development.

**Đầu ra:** đăng nhập được trên app và web bằng tài khoản mẫu; CI xanh.

### GĐ1 · Chấm công lõi (tuần 2–4)

- [ ] Web: tạo công trường, vẽ vùng GPS trên bản đồ (W-02), mẫu ca 4 mốc (W-03), gán nhân sự (W-04).
- [ ] App: xin quyền vị trí (M-02), màn Hôm nay (M-03), geofence chạy nền (M-04), chấm 1 chạm + selfie (M-05), hàng đợi offline (M-07).
- [ ] API: nhận sự kiện, kiểm tra trong vùng bằng PostGIS, chống gửi trùng, chống vị trí giả; tác vụ `compute-day`, `presence-alert`, `remind-slot`.
- [ ] Cảnh báo rời vị trí (M-06) và bảng điều khiển quân số trực tiếp (W-01).
- [ ] Hàm tính công trong `packages/shared` + bộ unit test Mục 11.1.

**Bổ sung bản đồ ở GĐ1:**

- [ ] Kết nối bản đồ miễn phí (OpenFreeMap + Photon) qua gói `packages/map` (Mục 5.1); API `/geo/*` có lưu đệm.
- [ ] Trình khởi tạo công trường ảo 5 bước (W-14): vẽ đa giác, hình tròn, nhập KML/GeoJSON; kiểm tra điểm; kích hoạt đẩy vùng xuống app.
- [ ] Màn "Bản đồ của tôi" cho công nhân (M-17).

* [ ] Nhập danh sách công nhân từ Excel/CSV (W-21, Mục 3.4): file mẫu, ghép cột, kiểm tra lỗi, nhập nền, gửi tin mời, hoàn tác 24 giờ.

**Đầu ra (Mốc G1):** 5 người dùng thử (3 Android khác hãng, 2 iPhone) chấm công tại 1 công trường thật trong 3 ngày; báo cáo tỷ lệ chấm tự động, độ trễ, mức hao pin.

### GĐ2 · Đơn từ, xác nhận (tuần 5–6)

- [ ] App: lịch công (M-08), giải trình (M-09), xin nghỉ (M-10), thông báo (M-12), tab Tổ của tôi (M-13).
- [ ] Web: hàng chờ duyệt + duyệt hàng loạt (W-06), danh mục ngày lễ nạp sẵn (W-07), lệnh tăng ca.
- [ ] API: luồng duyệt 2 cấp, tính lại công sau duyệt, tác vụ `auto-confirm`, số dư phép năm.

**Bổ sung bản đồ ở GĐ2:**

- [ ] Gửi vị trí trong giờ làm, bảng `worker_locations`, `location_pings`; WebSocket `/realtime`.
- [ ] Bản đồ toàn bộ công trường (W-15), bản đồ trực tiếp + thống kê + thẻ công nhân (W-16 đến W-18), bản đồ tổ đội trên app (M-18).

**Để GĐ4:** nhập DXF tọa độ VN-2000, khởi tạo tại hiện trường (M-16), bản đồ nhiệt (W-19), xem lại một ngày (W-20).

**Đầu ra:** một ngày thiếu mốc đi hết vòng giải trình → duyệt → công được tính lại đúng.

### GĐ3 · Bảng công, tiền công (tuần 7–8)

- [ ] Web: bảng công tháng người × ngày (W-08), sửa có lý do, chốt/mở chốt.
- [ ] Web: đơn giá theo người có lịch sử, phụ cấp, tạm ứng (W-09); tính lương kỳ.
- [ ] Xuất Excel/PDF theo mẫu (W-10) — **anh cung cấp file mẫu bảng chấm công, bảng lương hiện dùng trước giai đoạn này**.
- [ ] App: màn tiền công và phiếu lương (M-11).

**Đầu ra:** xuất bảng công, bảng lương 1 tháng dữ liệu mẫu, khớp tính tay 100%.

### GĐ4 · Hồ sơ, bảo mật (tuần 9–10)

- [ ] Web: hồ sơ CCCD, hợp đồng, cảnh báo hết hạn (W-05); nhật ký (W-12); gửi thông báo (W-11).
- [ ] Mã hóa cấp trường, link xem có hạn, TOTP cho admin, giới hạn tần suất, phát hiện root/jailbreak (Mục 9).
- [ ] Màn đồng ý dữ liệu cá nhân, tác vụ `retention-purge`, sao lưu và thử khôi phục.
- [ ] Hoàn thiện giao diện theo mockup đã duyệt; kiểm tra độ tương phản, cỡ chữ lớn.

**Đầu ra:** rà soát bảo mật theo Mục 9 không còn lỗi mức cao.

### GĐ5 · Thử thực địa, phát hành (tuần 11–12)

- [ ] Triển khai lên VPS chính thức, tên miền, HTTPS, Sentry.
- [ ] Thử 2 tuần tại 1 công trường, chấm công giấy song song để đối chiếu.
- [ ] Sửa lỗi theo phản hồi; tài liệu hướng dẫn 1 trang có hình cho công nhân; video 2 phút cho Ban chỉ huy.
- [ ] Nộp Google Play và App Store (EAS Submit), chuẩn bị mô tả quyền vị trí nền.

**Đầu ra (Mốc G2):** đạt toàn bộ tiêu chí Mục 11.2.

### Câu lệnh mẫu giao việc cho Agent

```
Bạn là kỹ sư phần mềm trưởng của dự án "Công trường ảo".
Đọc toàn bộ tài liệu Kế hoạch phát triển app Công trường ảo.
Nhiệm vụ lượt này: thực hiện Giai đoạn <số> — <tên>.
Quy tắc:
- Tuân thủ Mục 4 (nghiệp vụ) và Mục 6 (dữ liệu); không viết cứng tham số cấu hình được.
- Mọi giao diện tiếng Việt, theo Mục 8.
- Viết test trước cho logic tính công/tính tiền; CI phải xanh.
- Gặp điểm nghiệp vụ chưa rõ: ghi vào OPEN_QUESTIONS.md, chọn phương án an toàn và đánh dấu TODO.
- Kết thúc lượt: cập nhật CHANGELOG.md, liệt kê việc đã xong theo checklist giai đoạn và cách kiểm tra.
```

## 11. Kiểm thử, nghiệm thu và rủi ro

### 11.1 Quy định kiểm thử cho Agent

- Unit test (Vitest) cho toàn bộ hàm tính công, tính tiền trong `packages/shared`, độ phủ ≥ 90%; bộ ca kiểm thử tối thiểu: đủ 4 mốc, thiếu từng mốc, đi muộn trong/ngoài dung sai, chấm ngoài vùng, vắng mặt 45/75 phút, nghỉ nửa ngày, ngày lễ có đi làm, tăng ca qua nửa đêm, đổi đơn giá giữa tháng.
- Test tích hợp API với PostgreSQL + PostGIS thật (Testcontainers): điểm trong/ngoài vùng đa giác, gửi trùng sự kiện, phân quyền chéo công trường.
- Test giao diện web bằng Playwright; test app bằng Maestro cho 5 luồng: đăng nhập, chấm 1 chạm, xem lịch công, giải trình, xin nghỉ.
- Giả lập vị trí trên máy kiểm thử để thử vào/ra vùng (chỉ trong bản build kiểm thử).
- CI chặn merge khi lint, kiểm tra kiểu TypeScript hoặc test lỗi.

### 11.2 Tiêu chí nghiệm thu MVP

- [ ] Thử thực địa 2 tuần tại 1 công trường, ≥ 30 công nhân, đủ Android và iOS.
- [ ] ≥ 90% mốc chấm công được ghi nhận tự động hoặc 1 chạm, không cần giải trình.
- [ ] Đối chiếu song song với chấm công giấy: chênh lệch công tháng ≤ 1%, mọi chênh lệch có giải thích.
- [ ] Cảnh báo rời vị trí tới chỉ huy trong ≤ 35 phút kể từ lúc rời vùng.
- [ ] App tiêu tốn ≤ 5% pin cho một ngày làm việc 10 giờ.
- [ ] Chấm công khi mất mạng được đồng bộ đủ, không trùng, khi có mạng lại.
- [ ] Xuất bảng công và bảng lương Excel đúng mẫu công ty, kế toán không phải sửa tay.
- [ ] Công nhân mới tự dùng được sau ≤ 5 phút hướng dẫn.

### 11.3 Rủi ro chính và cách xử lý

| Rủi ro | Ảnh hưởng | Cách xử lý |
| --- | --- | --- |
| Android (Xiaomi, Oppo, Samsung) tắt app chạy nền để tiết kiệm pin | Không chấm tự động được | Hướng dẫn tắt tối ưu pin theo hãng máy (M-02); nút 1 chạm + nhắc làm dự phòng; foreground service có thông báo cố định trong giờ làm |
| iOS trễ sự kiện geofence vài phút | Giờ chấm lệch | Khung nhận chấm rộng; lấy giờ từ điểm GPS đầu tiên trong vùng |
| GPS sai số lớn khi trong nhà cao tầng, tầng hầm | Chấm thành "ngoài vùng" | Bán kính + sai số cho phép theo từng công trường; Giai đoạn 2 thêm QR/Wi-Fi công trường |
| Công nhân không có smartphone hoặc máy quá cũ | Không dùng được app | Tổ trưởng chấm hộ trên máy mình kèm selfie (nguồn ghi "chấm hộ"), hoặc Admin nhập có lý do |
| Apple từ chối app vì dùng vị trí nền | Chậm phát hành iOS | Giải thích rõ mục đích trong mô tả quyền; phát hành nội bộ bằng Apple Business Manager nếu cần |
| Công nhân phản đối bị theo dõi | Tỷ lệ dùng thấp | Chỉ theo dõi trong giờ làm, công khai quy tắc, công nhân tự xem được công và tiền công hằng ngày |

## Nguồn tham khảo

- [Expo SDK 58 — hướng dẫn nâng cấp](https://expo.dev/blog/how-to-upgrade-to-sdk-58.md) (RN 0.88, 10/2026)
- [Next.js — blog phát hành](https://nextjs.org/blog)
- [NestJS 12 (InfoQ)](https://infoq.com/news/2026/10/nestjs-12-observability)
- [Prisma ORM 8 với NestJS](https://www.prisma.io/blog/prisma-orm-8-nestjs)
- [Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15](https://thuvienphapluat.vn/van-ban/Cong-nghe-thong-tin/Luat-Bao-ve-du-lieu-ca-nhan-2025-91-2025-QH15-625628.aspx)
- [Nghị định 356/2025/NĐ-CP (EY tóm tắt)](https://www.ey.com/vi_vn/technical/tax/tax-and-law-updates/nghi-dinh-so-356-2025-nd-cp-quy-dinh-chi-tiet-mot-so-dieu-va-bien-phap-thi-hanh-luat-bao-ve-du-lieu-ca-nhan)
