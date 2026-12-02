# Phase A — CMS UI UX checkpoint

## Completed
- Team Leader Manga Manager: team perspective selector removed; fixed team context with team name/avatar.
- Team Leader Dashboard: team filter removed; dashboard scope remains team-specific.
- Team create form: name required, description optional, avatar file upload, no active toggle.
- Team active toggle: existing-team edit only, with confirmation and explicit public/Leader behavior note.
- Existing team cards: manual avatar, or current Leader profile avatar fallback, or default fallback.
- Team Leader assignment UI: modal and email lookup; no manual UID entry.
- Public inactive team detail: not exposed.
- Team avatar upload: Admin-only, validated R2 upload, public key/URL returned for team registry save.
- Existing authorization remains server-enforced.

## Verification
- Phase A team/Authority/Worker suite: 56 tests passed.
- Team avatar upload test: Admin allowed, Team Leader denied.
- Team Leader scope and cross-team denial tests pass.
- Worker and frontend syntax checks pass.

## Not changed
- No Live Chat.
- No DevTools deterrent.
- No migration, Billing, Cron, D1, report or credential changes.

## Tiếp tục phát hành

- PR #17 đã merge tại `8dbc7c5adb2b627d4e1d66518fd21e565b6b2639`. CI main `46866852135` và Pages `46868855556` thành công. Checkout mới `.worktrees/helium-phase-a-release` dựa trên `aafbdd182d885fe18431b8c27c463bb5e9b07e4d`.
- Owner duyệt triển khai đúng hai thay đổi avatar trên Worker và khôi phục hành vi public của nhóm inactive. Cờ `active` lưu trên registry `teams.json`. Khi tắt, các thao tác CMS của Team Leader bị chặn theo nhóm. Hiển thị nhóm và manga đã xuất bản, chương, lượt xem lịch sử và báo cáo giữ nguyên.
- Bổ sung preview, bỏ ảnh và phản hồi tiến trình trong CMS. Kiểm tra tập trung 49/49. Nhánh ledger trên main thiếu module backend và chưa phản ánh bản tra Firebase email live. Vì vậy bản triển khai này chỉ áp dụng nhánh upload đã duyệt và cột avatar vào bundle active đã khóa version, chạy validator cấu hình canonical rồi kiểm tra binding, Secret và Cron sau deploy.
