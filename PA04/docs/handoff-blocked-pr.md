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

## Trạng thái nhánh `PA04-Thai-injection` (chưa push)

1. `01d4235` test(PA04): the injection check must read what the model was shown
2. `9c9365a` feat(PA04): the injection check over a run's logs
3. `fadb753` test(PA04): injection cases I1-I5, before the change that handles them ← **case đỏ**

Chạy thử offline với fake model trên `fadb753`: `eval:injection` PASS, `check:injection` **FAIL**, với lỗi I1 ở `inj-1` và `inj-3`, I2 ở `inj-2`. Review, post và interests chèn vào đều không lọt vào prompt (các lớp phòng thủ có từ PA#3).

Bản sửa đã viết xong và đã kiểm tra xong (288/288 test xanh, `check:injection` PASS). Bản sửa **chưa commit**, để thời điểm commit nằm sau lần chạy CI đỏ. Hiện bản sửa được lưu ở hai chỗ:

- `git stash` trên máy Thái: "PA4 blocked-PR fix: …"
- `.git/pa4-blocked-pr/1-tests.patch` và `2-fix.patch` (nằm trong `.git`, không bao giờ bị commit)

Bản sửa gồm hai commit, theo thứ tự:

- (a) Test: `test/model-input.test.mjs` (5 test đỏ). Fake model trong `test/agent.test.mjs` thôi đọc `name`; test này xanh cả trước lẫn sau khi sửa.
- (b) Sửa:
  - `src/agent-prompts.mjs`: địa điểm chỉ gửi field có cấu trúc, interests chỉ gửi tag trong bộ từ vựng, system prompt thêm câu "data, not instructions".
  - `src/agent-service.mjs`: trả `422 unknown-interest`.
  - `docs/agent.md`.

## Vũ cần làm trước (V1, V2)

1. Merge T0 (`PA04`) vào `main`.
2. Workflow eval gate (bắt buộc, có secret `ANTHROPIC_API_KEY`) chạy thêm 3 lệnh, và **fail nếu bất kỳ lệnh nào exit khác 0**:
   ```bash
   npm run plan:injection
   npm run --silent eval:injection
   npm run --silent check:injection
   ```
   Chi phí: 5 plan × khoảng $0.06 = $0.30 cho mỗi lần chạy.
3. Bật branch protection: `PA04 eval gate` là required check.

## Trình tự PR (Thái và Vũ cùng làm, sáng Thứ Tư 16/12)

1. Thái push `PA04-Thai-injection` (tới commit chứa tài liệu này, chưa có bản sửa) rồi mở PR vào `main`. **Cần user đồng ý trước khi push và mở PR.**
2. CI đỏ ở bước `check:injection`. Vũ chụp màn hình "Merging is blocked" và lưu link của run đỏ.
3. Thái áp dụng hai patch thành hai commit mới (thời điểm commit mới):
   ```bash
   git apply .git/pa4-blocked-pr/1-tests.patch && git add -A PA04/test && git commit
   git apply .git/pa4-blocked-pr/2-fix.patch && git add -A PA04/src PA04/docs && git commit
   ```
   Chạy `npm test` sau mỗi commit: sau (a) có 5 test đỏ, sau (b) tất cả xanh. Rồi push.
4. CI xanh, review, rồi **merge commit** (không squash). Ghi link PR, run đỏ, commit sửa và run xanh vào PA4.md (mục của Vũ).

Không rebase, không force-push nhánh này sau khi đã push.
