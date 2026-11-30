# SPEC-01 — Khởi tạo monorepo và development workflow

**Project:** BRT v1.2 · **Status (30/11/2026):** Implemented and accepted per TEST-01 T01-01–T01-07; T01-07 is a scoped accessibility audit of the foundation shell, not a full WCAG conformance certification.
**Dependencies:** Không  
**Scope:** Nền tảng kỹ thuật (bổ sung)  
**Test contract:** [TEST-01](../tests/TEST-01-foundation.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production tuân thủ [chính sách dữ liệu toàn dự án](../README.md#no-mock-business-data): không có dữ liệu nghiệp vụ giả và thiếu nguồn được duyệt thì empty/unconfigured. Synthetic fixtures chỉ được dùng trong PostgreSQL test environment cô lập, tự cleanup, không dùng PII và không vào production artifacts.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Kiểm tra Bun của user (`$HOME/.bun/bin/bun` nếu PATH chưa nạp), Git, Docker Engine/Compose và dung lượng trước khi bootstrap repo. Reuse host tools; chỉ cài project dependencies và Playwright prerequisites thiếu. Không cài Node.js/npm hay Docker Desktop mặc định. Ghi phiên bản thực tế và blocker.

### Deliverables
- Bun workspace gồm `apps/web` (Svelte 5 + Vite + shadcn-svelte + Tailwind), `apps/api` (Hono), `packages/contracts` (Zod schemas/types), `packages/domain` (pure functions), `packages/db` (Drizzle/PostgreSQL).
- TypeScript strict; một lockfile; version dependencies pin bằng lockfile, không đoán version. Chọn các phiên bản stable tương thích Bun và Ubuntu 26.04 LTS; kiểm tra adapter Bun SQL của Drizzle và Better Auth bằng spike trước khi chốt package. Nếu không tương thích, báo blocker, đề xuất driver PostgreSQL tương thích; không tự đổi database/runtime.
- API `GET /api/health/live` trả 200 khi process sống, `/api/health/ready` trả 200 khi DB sẵn sàng, 503 khi chưa sẵn sàng; không trả version/secrets/connection string.
- Production: Hono phục vụ `dist` của Svelte, SPA fallback chỉ cho GET navigation không phải `/api/*`; assets có cache phù hợp, API nghiệp vụ `Cache-Control: no-store`. Dev Vite proxy `/api` đến Hono, không bypass auth.
- Scripts thống nhất ở root: `bun run dev`, `bun run build`, `bun run typecheck`, `bun run lint`, `bun run test:unit`, `bun run test:integration`, `bun run test:e2e`, `bun run db:migrate`. Migration tạo schema, không tạo business records.
- `.env.example` chỉ placeholder; `.env`, dumps, private templates, test artifacts chứa PII không được commit. Validate env lúc startup; fail closed nếu thiếu secret production. `APP_ORIGIN`, `DATABASE_URL`, `AUTH_SECRET`, `APP_ENV`, `PORT`; server time UTC, business timezone Asia/Ho_Chi_Minh.
- Từ chối giá trị `AUTH_SECRET` ví dụ và secret production ngắn hơn 32 ký tự; lỗi chỉ nêu tên trường, không echo giá trị.

### Ranh giới nghiệp vụ và giao diện nền tảng

BRT chỉ hỗ trợ soạn email và tạo thư CFM; không phải booking engine, pricing engine hay hệ thống quản lý đặt phòng. SPEC-01 không thêm chức năng nghiệp vụ ngoài 42 chức năng đã chốt. Không triển khai bất kỳ phép tính giá phòng, tổng tiền booking, tổng phụ thu, thuế, VAT, chiết khấu hoặc công nợ nào. Giá phòng do nhân viên nhập trực tiếp; giá dịch vụ phụ thu lấy từ catalog đã cấu hình. Ứng dụng chỉ nhận diện, kiểm tra hợp lệ, chuẩn hóa định dạng và chèn dữ liệu được cung cấp vào template. Parser không được suy diễn giá hoặc tự tạo thông tin còn thiếu.

App shell áp dụng Professional Internal Productivity Tool: Inter, Lucide, navy `#1E3A5F`, neutral surfaces, light/dark mode, desktop-first responsive, compact density, keyboard-friendly interactions, split-pane draft/preview, minimal motion và design tokens nhất quán; WCAG 2.2 AA là mục tiêu accessibility. Không tạo dashboard KPI hoặc biểu đồ. SPEC-01 chỉ dựng cấu trúc nền; không thực thi composer, parser, generation, lưu trữ hay gửi email/CFM.
### Nghiệm thu
Clean checkout có thể install frozen lockfile, build và chạy theo README dev do agent cập nhật; không có production credentials trong repo. Không tự triển khai cloud hoặc provision resource.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-01, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Workspace shell khởi chạy bằng README dev commands; theme preference hỗ trợ light/dark và fallback theo hệ điều hành; production bundle phục vụ SPA navigation và assets đúng cache policy.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
