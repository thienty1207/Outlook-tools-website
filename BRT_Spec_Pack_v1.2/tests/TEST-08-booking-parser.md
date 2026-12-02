# TEST-08 — Parser booking một dòng

**Linked spec:** [SPEC-08](../specs/SPEC-08-booking-parser.md)

**Execution evidence:** [SPEC-08 current evidence](../../docs/execution/SPEC-08-2026-12-01.md)

**Status:** IN PROGRESS — parser/API/UI acceptance chưa chạy; isolated helper-unit evidence is recorded below.

**Dependencies:** 03, 04, 05
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Parser chạy TypeScript/Bun, không cần Python, Rust, AI hoặc queue. Test timezone business rõ ràng, không phụ thuộc timezone cục bộ Ubuntu.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/booking-parser.test.ts`, `tests/integration/booking-parser.test.ts`, `tests/e2e/booking-parser.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T08-01 | UNIT | Synthetic booking input trong test fixture có booking code, tên khách, số người lớn, số trẻ dưới 12 tuổi, stay, room, rates/services và total | Parser giữ riêng booking code, adult count và child count; chỉ gộp/mapping khi owner xác nhận; giá chỉ lấy khi staff nhập, không tra đơn giá dịch vụ hoặc tự tạo total. |
| T08-02 | UNIT | Synthetic booking có các trường tùy chọn/Unicode | Parser giữ nguyên Unicode và số lượng được nhập rõ; không suy diễn giá dịch vụ hay khoản tiền tổng. |
| T08-03 | UNIT | Synthetic date tokens include the owner-provided English examples (`02nd Feb 2027`, `01st Mar 2026`, `08th Dec 2026`) and Vietnamese example (`20/03/2026`) | Parse valid full-year calendar dates; reject impossible dates and invalid ordinal suffixes. |
| T08-04 | UNIT | Synthetic booking thiếu năm hoặc có range ngày không hợp lệ | Báo lỗi tương ứng; không suy đoán hoặc rollover; date-range delimiters still require owner-approved line grammar. |
| T08-05 | UNIT | Synthetic staff-entered price strings gồm `k`/`tr`/`triệu`, decimal separator và VND digits | Chỉ chuẩn hóa representation theo grammar đã duyệt, không tính giá/tổng; format mơ hồ bị reject. |
| T08-06 | UNIT | Synthetic booking có code lạ, lặp hoặc mơ hồ | Báo issue tương ứng; không silent drop/merge. |
| T08-07 | UNIT | Synthetic booking có Unicode/ký tự đặc biệt hoặc chạm giới hạn parser | Giữ dữ liệu hợp lệ an toàn; chặn nội dung vượt giới hạn. |
| T08-08 | INT | Synthetic booking tham chiếu room code chỉ thuộc property khác trong test DB | UNKNOWN_ROOM; không cross-property; fixture rows tự cleanup. |
| T08-09 | UNIT | Synthetic booking thiếu room/service quantity rõ ràng | Trường quantity tương ứng là `null`; parser không mặc định 1 hoặc suy ra số lượng. |
| T08-10 | UNIT | Synthetic booking có check-in/check-out ở hai năm lịch liên tiếp | Parse ISO/Gregorian đúng; nights bằng chênh lệch calendar-date thực tế, không rollover đoán hoặc phụ thuộc timezone. |
| T08-11 | UNIT | Synthetic staff-entered rate using the owner-provided `VND/room/night` notation plus unapproved suffix/unit forms | Parse a synthetic amount under the approved grammar; never multiply by room count or nights; reject unapproved ambiguous forms. |

## Bằng chứng thành phần hiện tại — 01/12/2026

### Quy ước mới nhận từ anh Văn — 02/12/2026

Các thông tin này chỉ cập nhật test design; parser chưa được triển khai nên không được tính là test đã chạy:

- T08-03/T08-04 cần bao phủ các ví dụ ngày tiếng Anh `02nd Feb 2027`, `01st Mar 2026`, `08th Dec 2026` và ngày tiếng Việt `20/03/2026`; tiếp tục reject ngày sai lịch, thiếu năm và thứ tự mơ hồ.
- T08-01/T08-02 cần dùng đúng thứ tự booking đã cung cấp: booking code, tên khách, người lớn/trẻ em dưới 12 tuổi, check-in, check-out, số đêm, loại phòng/số lượng, rate/phụ thu, tổng.
- Booking code chưa được xác nhận là `Confirmation No.`; số người lớn và trẻ dưới 12 tuổi chưa được xác nhận là `pax` hay trường template nào. Parser phải giữ riêng các giá trị này; T09 integration mapping tiếp tục deferred tới SPEC-09.
- T08-11 cần ghi nhận notation `VND/room/night` từ ví dụ anh Văn cung cấp; con số trong ảnh không được xem là giá catalog được duyệt hoặc dùng làm fixture. Test chạy bằng amount tổng hợp trong môi trường cô lập, không nhân với số phòng/đêm. Chưa được suy ra cú pháp tiền khác.
- Chưa có dòng booking hoàn chỉnh hoặc dấu phân cách; các case parse line, extra bed và surcharge vẫn BLOCKED, không tự dựng câu mẫu để đánh dấu PASS.

Các kết quả sau chỉ xác nhận helper/contracts, không nghiệm thu toàn bộ test case hay SPEC-08:

| Case | Trạng thái acceptance | Evidence hiện có |
|---|---|---|
| T08-03/T08-04 | BLOCKED | Date-range helper tests cover invalid/equal/reversed dates, no-year ambiguity and unsupported shorthand; full booking-line parser not implemented. |
| T08-06 | BLOCKED | Exact code/alias and duplicate-service helper tests pass; full-line tokenization and API response are not implemented. |
| T08-07 | BLOCKED | Request contract rejects empty input and 501 Unicode code points; full parser special-character and raw-body boundary tests remain. |
| T08-09 | BLOCKED | Room/service token helpers preserve absent quantity as `null`; full-line grammar remains pending. |
| T08-10 | BLOCKED | Cross-year date helper test passes under default TZ, UTC and America/Los_Angeles; full booking-line parser remains pending. |
| T08-01/T08-02/T08-05/T08-08/T08-11 | NOT RUN | Depend on full-line grammar, isolated PostgreSQL integration, or owner-approved rate grammar as applicable. |

Focused command: `bun test tests/unit/booking-parser.test.ts` — 8 passed / 31 assertions. Date-only subset ran under three timezones — 5 passed / 18 assertions each. `bun run typecheck` and `bun run lint` passed. No parser API, database fixture, UI, rate normalization, production data, or migration has been added.

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
