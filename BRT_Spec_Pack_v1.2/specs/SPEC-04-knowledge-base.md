# SPEC-04 — Knowledge Base, chính sách và workflow duyệt

**Project:** BRT v1.2 · **Status:** Implemented and accepted for current automated scope (2026-12-01)
**Dependencies:** 02, 03  
**Scope:** S01, S02, S05, S06, S07  
**Test contract:** [TEST-04](../tests/TEST-04-knowledge-base.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production không seed nội dung nghiệp vụ; khi chưa có nội dung được duyệt, Knowledge Base rỗng và các flow phụ thuộc bị chặn. TEST-04 có thể dùng topic/revision fixtures tổng hợp trong PostgreSQL test environment cô lập và tự cleanup; không dùng PII hay phát hành fixtures cùng app.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Knowledge Base production chạy trên Bun/Hono/PostgreSQL đã chọn và không seed nội dung; test-only synthetic fixtures được phép trong PostgreSQL cô lập và phải cleanup. Không cài search service/Redis.

### Functional requirements
- S01: quản lý thông tin tiện ích/dịch vụ theo property và locale; S02: nội dung chính sách trẻ em, hoàn/hủy, thanh toán; không lấy web hoặc AI tự sinh. S05: alias Anh/Việt cho service/topic; service code canonical quản lý cùng SPEC-05.
- S06: effective dates; policy/price lookup theo ngày áp dụng được nhân viên chọn hoặc xác nhận, không mặc định ngày booking khi chưa biết cơ sở tính hiệu lực. S07: editor tạo/sửa draft, admin approve/retire; chỉ APPROVED + còn hiệu lực được dùng để tạo thư.
- API `GET /api/kb/topics?propertyId&locale&asOf`, `GET /api/kb/search?q&propertyId&locale&asOf`, `POST /api/admin/kb/revisions`, `PATCH /api/admin/kb/revisions/:id` (draft), `POST .../:id/approve`, `POST .../:id/retire`. Payload schemas Zod; query pagination max100, q max200 chars. Response search topicKey, label, matching alias, revisionId; không expose draft cho user.
- Search normalize Unicode NFC, trim/collapse whitespace, case insensitive; có folded diacritics phục vụ tiếng Việt (đ/Đ -> d), exact code/alias ưu tiên, fuzzy Fuse.js chỉ gợi ý không tự áp dụng. Trùng alias hoặc điều kiện cho ra nhiều kết quả: yêu cầu chọn.
- Topic alias sets được lưu theo content revision; alias của draft không ảnh hưởng tìm kiếm revision đã duyệt. Migration chỉ chuyển các alias topic đã tồn tại sang revision tương ứng để bảo toàn dữ liệu nâng cấp; database mới vẫn rỗng dữ liệu nghiệp vụ.
- Policy conditions dạng schema khai báo (min/max tuổi, số lượng, điều kiện applicable do quản trị nhập), không eval expression hoặc code; thiếu context bắt buộc thì báo thiếu, không tự chọn. Không tự dịch EN/VI; nếu thiếu locale chặn generate.
- UI danh sách/filter theo property/locale/status, form versioned, diff draft/current, approval reason và audit metadata. Không ghi đè nội dung đã duyệt.
### Nghiệm thu
User chỉ nhận đúng nội dung đã duyệt có hiệu lực; editor/admin nhìn thấy trạng thái và lý do validation. Nếu chưa có chính sách hoặc giá được duyệt, trả empty/unconfigured state và chặn flow cần nội dung đó.

### SPEC-03 authorization integration gate
Closed by SPEC-04: TEST-04 ran real user/editor/admin sessions through draft create/edit, approval, retirement, and public search against isolated PostgreSQL. Only editor/admin can manage drafts, only admin can approve/retire, ordinary users cannot read drafts, and denied writes leave revision/audit state unchanged. This closes the SPEC-03 endpoint integration gate without changing SPEC-03's independent middleware evidence.

### Deferred acceptance gates
Property-owner approval of real business content, production runtime role provisioning/ingress, downstream CFM generation in SPEC-09, and canonical service/rate lifecycle in SPEC-05 remain at their owning phase. SPEC-04 verifies service-code alias search against an existing synthetic service-code row in the isolated test database; it does not certify SPEC-05 lifecycle or production content.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-04, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
- Execution evidence: [SPEC-04 execution report](../../docs/execution/SPEC-04-2026-12-01.md); TEST-04 current-scope automated criteria passed.
