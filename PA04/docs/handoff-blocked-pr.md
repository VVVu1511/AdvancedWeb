# PR bị chặn (tiêu chí 1): case đỏ và bản sửa đã chuẩn bị (Thái → Vũ)

Cập nhật 14/12. Tài liệu nội bộ của nhóm, để phối hợp V4 và T4.

## Chọn case đỏ nào

Đã cân nhắc ba ứng viên:

| Ứng viên | Đỏ chắc chắn với model thật? | Kết luận |
| --- | --- | --- |
| Nhóm có tổng ngân sách 0, buổi tối mưa → `no-stop-fits` | Không. `search_places` vẫn trả về nhiều nơi miễn phí trong top 20 (đã quét toàn bộ cặp interest × khung giờ × ngày, không có case nào top 20 thiếu nơi miễn phí). Model thật có thể chọn đúng nơi miễn phí, khi đó CI xanh. | Đã sửa luôn trên `PA04-Thai-heldout` (`d257d00` → `e626ddc`) |
| 3 buổi tối từ điểm xuất phát → `EMPTY_DAY` | Không. Chỉ đỏ khi model xếp một nơi sắp đóng cửa lên đầu ngày 1. | Đã sửa luôn (`dbaf74c` → `3104c20`) |
| **Injection I1/I2: câu chèn trong `description` và `opening_hours_note` lọt vào prompt** | **Có.** `scoreInput` gửi nguyên hai field này, và `p010`, `p021` luôn có trong kết quả search của `inj-1`, `inj-2`, nên marker chắc chắn nằm trong `model-log.jsonl`, bất kể model trả lời gì. `npm run check:injection` exit 1. | **Chọn làm case đỏ** |

Case đỏ không phụ thuộc vào đánh giá của model, nên PR chắc chắn bị chặn. Bản sửa cũng chắc chắn làm gate xanh lại. Cách này còn khớp yêu cầu của rubric: "mỗi case injection được commit trước thay đổi xử lý nó".

## Trạng thái (cập nhật 14/12 tối, sau khi PR #26 của Vũ được merge)

PR #26 đã đưa vào `main`:
- workflow `PA04 quality gate`, chạy `plan:injection`, `eval:injection`, `check:injection`;
- `check-run.mjs` của Vũ;
- một request đối chứng `injection-test-1`.

Lần chạy trên `main` **xanh nhưng không gọi model**: bước plan không nhận key, `scoredByCode: 1`, `inputTokens: 0`. Lý do là cơ chế dự phòng chấm điểm bằng code vẫn viết plan, và gate lúc đó không kiểm tra chuyện này.

Nhánh `PA04-Thai-injection` (#23) sau khi xử lý:

1. `19a9b1a`: merge `main`, giữ nguyên `check-run.mjs` và test của Vũ. Gộp request thành 6 dòng (`injection-test-1` cùng `inj-1` đến `inj-5`). `markers.json` theo định dạng của Vũ: 6 câu chèn là marker chung, mỗi request có một mục, `honestPlaces` cho `inj-5`. Lệnh plan và eval injection đọc lại `evals/injection-data`.
2. `6a5108f` (test), rồi `401b746` (code): `check-run` báo **`MODEL_NOT_USED`** khi `scoredBy` của plan khác `"model"`. Từ giờ thiếu key là gate đỏ, không còn xanh giả.
3. `2ed4b49`: bước plan nhận `ANTHROPIC_API_KEY` từ secret của repo.

Chạy offline với fake model trên nhánh này: `npm test` 305/305, `eval:injection` PASS, `check:injection` **FAIL** đúng ở I1 (`inj-1`, `inj-3`) và I2 (`inj-2`). Đây là case đỏ.

Bản sửa vẫn **chưa commit**, đã được dựng lại trên `2ed4b49`. Chỉ áp test thì 5 test đỏ; áp cả bản sửa thì 310/310 xanh và `check:injection` PASS. Bản sửa nằm ở:
- `git stash` trên máy Thái;
- `.git/pa4-blocked-pr/1-tests.patch` và `2-fix.patch`.

Bản sửa gồm hai commit:
- (a) `test/model-input.test.mjs`. Fake model trong `test/agent.test.mjs` thôi đọc `name`.
- (b) `src/agent-prompts.mjs`: chỉ gửi field có cấu trúc, interests chỉ là tag. `src/agent-service.mjs`: trả `422 unknown-interest`. Thêm `docs/agent.md`.

## Vũ (chủ repo) cần làm, Thái không có quyền admin

1. **Thêm secret `ANTHROPIC_API_KEY`** (Settings → Secrets and variables → Actions). Nên dùng key riêng cho CI, có đặt giới hạn chi tiêu. Mỗi lần chạy gate có 6 plan, khoảng $0.36.
2. **Bắt buộc check `PA04 test` trên `main`.** Đã có: branch protection của `main` bắt buộc `PA02 lint`, `PA02 format check`, `PA02 typecheck`, `PA02 test`, `PA03 test` và `PA04 test`. Ruleset tên `main` (id 28051855) thực ra áp dụng cho `refs/heads/feature/ai-travel-planner`, không phải `main`. Ghi chú trước đây nói ruleset của `main` chưa có check bắt buộc là đọc nhầm.

## Trình tự còn lại

1. Sau hai việc trên, chạy lại CI của #23 (bấm **Update branch**, hoặc đẩy một commit mới). Gate phải đỏ ở `check:injection` với `PROMPT_INJECTION_MARKER` (I1, I2) và có token thật. Vũ chụp "Merging is blocked" và lưu link của run đỏ.
2. Thái áp hai patch thành hai commit mới, rồi push:
   ```bash
   git apply .git/pa4-blocked-pr/1-tests.patch && git add -A PA04/test && git commit
   git apply .git/pa4-blocked-pr/2-fix.patch && git add -A PA04/src PA04/docs && git commit
   ```
3. Gate xanh, review, rồi **merge commit**. Ghi link PR, run đỏ, commit sửa và run xanh vào PA4.md.

Không rebase, không force-push nhánh này.
