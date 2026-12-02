# Phase C — Community Live Chat

## Release gate

Nhánh `feature/community-live-chat` tại `.worktrees/helium-phase-c`, base `2a9e870c3d28c3b97e190479a06747959f604cd6`. UI mặc định tắt và gateway đòi `CHAT_ENABLED=true`. Chưa tạo tài nguyên cloud hay gửi dữ liệu giả tới production.

Đề xuất thêm đúng một class SQLite Durable Object `CommunityRoom` vào Worker CMS hiện có, binding `CHAT_ROOM` và một migration `new_sqlite_classes = ["CommunityRoom"]` với tag mới. Cả hai màn hình dùng object tên `global`, không dùng Firestore. Gateway chỉ chuyển WebSocket theo origin đã duyệt. Auth gửi qua frame đã mã hóa, tài khoản được kiểm tra khi xác thực phiên, grant ghi hết hạn tối đa 5 phút. Admin moderation gọi Authority qua binding ledger mỗi thao tác. Không query D1 theo người nhận. Giữ R2 và Worker ledger hiện có, không thêm R2.

Mặc định 250 kết nối/phòng, 5/IP, 2 phiên xác thực/tài khoản và throttle kết nối theo IP. Chặn 300 ký tự, mặc định 2 giây giữa lần gửi và 20 lần/phút, giữ quota trong SQLite qua reconnect. 30 tin hiển thị và tối đa 1.500 bản ghi trong vòng 24 giờ. Audit giới hạn 3.000 dòng/30 ngày, báo cáo 5.000 dòng/7 ngày. Ban chat tách khỏi quyền CMS.

## Ước tính tăng thêm mỗi tháng

Giả sử 30 ngày. Một kết nối tạo một Worker request và một DO request; mỗi frame vào tính 1/20 DO request. Trung bình 300 byte mỗi lượt fan-out. Ước tính storage gồm tối đa 30 dòng đọc history/kết nối và guard/rate/contact. Ước tính duration dùng 20 ms/kết nối, 10/20/60 ms/tin theo fan-out, và 10% phiên xác thực mỗi phiên thêm 200 ms. Đo thực tế trước mở.

| Kịch bản | Kết nối / tin gửi vào / người nhận mỗi tin | DO requests | Fan-out | SQLite đọc / ghi (xấp xỉ) | DO GB-s |
|---|---:|---:|---:|---:|---:|
| Thấp | 30.000 / 5.000 / 12 | 30.250 | 60.000 lượt, 18 MB | 1 triệu / 0,075 triệu | 160 |
| Vừa | 300.000 / 100.000 / 50 | 305.000 | 5 triệu lượt, 1,5 GB | 10 triệu / 0,9 triệu | 1.792 |
| Cao | 2 triệu / 1 triệu / 200 | 2,05 triệu | 200 triệu lượt, 60 GB | 65 triệu / 7 triệu | 17.920 |

Fan-out là lượng dữ liệu, Cloudflare không tính riêng outgoing WebSocket messages. Nếu hạn mức Paid còn đủ, thấp/vừa ước tính **$0** phát sinh. Cao vượt 1 triệu DO requests khoảng **$0,16**, các hạng mục còn lại trong hạn mức giả định. Nếu toàn bộ hạn mức đã bị workload khác dùng hết, kịch bản cao khoảng **$8,3** theo số đo giả định, trước thuế, sự cố hoặc lưu lượng ngoài mô hình. Công thức dùng $0,30/million Worker requests, $0,02/million CPU-ms, $0,15/million DO requests, $12,50/million GB-s, $0,001/million rows đọc, $1/million rows ghi và $0,20/GB-month SQLite. Giả định Worker 2 ms CPU/kết nối và storage dưới 20 MB. Không tạo subscription mới. [Giá Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Giá Workers](https://developers.cloudflare.com/workers/platform/pricing/)

Kiểm tra release phải đo request và CPU Worker, duration DO, số frame vào/ra, hàng SQLite, số D1 đọc theo kiểm duyệt và xác minh R2 tăng 0. Cần owner duyệt class/binding/migration và chi phí dự kiến trước provisioning.

## Kiểm tra local

- `node --test scripts/test-community-chat.mjs scripts/test-worker-authorization.mjs`: 45/45.
- `HELIUM_WRANGLER_MODULES` trỏ tới `node_modules` của Wrangler, rồi `node --test scripts/test-community-chat-integration.mjs`. Miniflare dùng WebSocket thật, DO SQLite và khóa Firebase fixture chỉ trong tiến trình. Xác minh guest, chữ ký, realtime hai client, reconnect, chống spam, chặn Team Leader moderation, mute/ban và xóa realtime. Không dùng tài khoản, token, DB hay room production.
- Trang riêng chỉ tải CSS/JS riêng, Firebase và logo. CSP không cho phép ad loader. Cần kiểm tra mạng Chrome và thao tác nhập trên mobile với fixture trước activation.

## Checkpoint phát hành

- Chrome local ở viewport 390 px: ô nhập hiển thị, focus được, không tràn ngang. Network không ghi nhận HTTP(S) bên ngoài fixture. Trang chủ production vẫn yêu cầu ad loader `al5sm.com/tag.min.js`. Chrome giả lập kích thước màn hình, chưa kiểm tra bàn phím trên thiết bị thật.
- Wrangler CMS 4.170.0 dry-run build thành công. Cấu hình dry-run hiện có chỉ khai báo R2, chưa khai báo DO.
- Phase C chưa có PR hoặc deployment. Bước tiếp theo sau phê duyệt là chuẩn bị manifest từ cấu hình CMS production đã xác minh, thêm đúng binding/migration đã duyệt, đối chiếu cấu hình và xác minh chi phí trước activation. Giữ chat tắt khi các gate chưa đạt.
