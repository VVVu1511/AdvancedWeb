# H8: khung slide, kịch bản talk, bài đăng Facebook (Thái → Vũ, Linh)

> Tài liệu nội bộ. Slide viết bằng tiếng Anh, talk được nói tiếng Việt (brief §3).
> Chỉ dùng số trong `results/summary.md` bản chính thức (H6/H7).
>
> **Cập nhật 2026-12-16:** bản cuối là `slides.pdf` (build bằng
> `uv run --with reportlab python scripts/build_slides.py`) và `TALK.md`.
> Kịch bản nói chỉ còn ở `TALK.md`; §3 bên dưới đã bỏ. §1 (quy ước slide) và §4
> (bài đăng Facebook) vẫn dùng. Bảng §2 đã sửa cho khớp `slides.pdf`.

## 1. Template slide

| Mục | Quy định |
|---|---|
| Khổ | 16:9, xuất `slides.pdf` |
| Font | Một font sans (Inter hoặc Arial). Tiêu đề 36 pt, chữ thường ≥ 20 pt |
| Con số chính | ≥ 48 pt, đậm, luôn kèm **đơn vị** và **spread**, theo mẫu `<trust> → <verify> <đơn vị> (min–max <a–b> → <c–d>, 5 seeds)`. Không bao giờ dùng số từ `build/fake-results` hay bất kỳ output nào có dòng SYNTHETIC |
| Màu | `trust` = cam `#c2410c`, `verify` = xanh `#1d4ed8` (khớp biểu đồ của `analyze.py`). Nền trắng, chữ `#111` |
| Chú thích nguồn | Góc dưới mỗi slide có số: `source: results/summary.md, table "Headline"` hoặc tên file log. Slide có fact: `[S-P1]` khớp `docs/sources.md` |
| Biểu đồ | Chỉ dùng PNG trong `results/figures/`, không vẽ lại bằng tay |
| Số slide | 10–12 cho 8 phút |

## 2. Danh sách slide và người làm

| # | Slide | Nội dung | Người |
|---|---|---|---|
| 1 | Title + question | "Your A2A agent says 'completed'. Should you believe it?" + câu hỏi đầy đủ (REPORT §1) | Thái |
| 2 | Why it matters | A2A v1.0 stable 2026-03-12 [S-A1]; false success là failure mode đã đo được: "3% đến 75.8% số lần thất bại, tùy bối cảnh" [S-P1], không trích 75.8% một mình; rogue agent qua Agent Card [S-P3, S-P4]; bug stream thật đã bị đóng do stale, chưa ai sửa [S-G1, S-G2] | Thái |
| 3 | Baseline vs change | Bảng 2 cột trust / verify, một điểm khác nhau | Thái |
| 4 | Architecture | Sơ đồ router → fault proxy → order agent / rogue agent → SQLite primary; replay seams, không claim interoperability của SDK | Vũ |
| 5 | Fault model | Bảng 6 lỗi L1, L2, L3, F1 written, F1 unwritten, F2: hành vi và rủi ro | Vũ |
| 6 | Held fixed + demo | Bảng held fixed; chụp lệnh `uv run measure` đang chạy | Vũ |
| 7 | The run log | Ảnh log thật (`results/trust/1/events.jsonl` + output của lệnh đo) | Linh |
| 8 | Headline | `results/figures/headline.png` + con số lớn: **% lời nói dối bị bắt** (trust → verify) và silent wrong /100, kèm cột Change (hiệu từng cặp seed) | Linh |
| 9 | Cost | `results/figures/latency.png` + DB reads/task + false alarms/100 | Linh |
| 10 | Sensitivity | `results/figures/sensitivity_window.png` (W càng nhỏ, báo động giả càng nhiều) + cái giá của W dài: p95 310 → 1010 ms | Thái |
| 11 | Recommendation | Khuyến nghị 1 câu + 3 gạch "When NOT to use" | Thái |
| 12 | Limits + what verify does not fix | `payload_to_rogue` như nhau ở hai policy; lỗi tương quan; lag giả lập | Thái |

## 3. Kịch bản talk

Đã chuyển sang `TALK.md` (bảng thời gian của cả nhóm, các con số bắt buộc nói, và
gợi ý từng slide cho đoạn của Thái). Bản nháp trước khi có kết quả có ba câu sai
so với bản chạy thật, nên đã bỏ: kiến trúc "ADK, LangGraph, CrewAI qua
`a2a-sdk`" (bản replay không cài các framework này), dự đoán "trust ≈ 12/100"
(dự đoán đã commit là ≈ 14) và "trust không có spread" (kết quả thật 12–16).

## 4. Bài đăng Facebook (soạn sẵn để Linh đăng)

```
#AWADSeminar23KTPM1
E4 · Trust the A2A task state, or verify the outcome?

Question: When a remote A2A agent from another framework says "completed" for work it never did, does checking the order database instead of trusting the task state cut wrong orders per 100 tasks, and what does it cost in latency and false alarms?

Headline: Silent wrong orders fell from 13.5 [12–16] to 0 [0–0] per 100 tasks over 5 seeds, for +99 ms median latency.

Talk (12:17, original speed): https://github.com/VVVu1511/AdvancedWeb/raw/refs/heads/seminar/seminar/seminar_final.mp4
Repo (re-run it yourself): https://github.com/VVVu1511/AdvancedWeb/tree/seminar/seminar
```

Brief §4 yêu cầu: bắt đầu bằng `#AWADSeminar23KTPM1`, có tiêu đề, câu hỏi, **một** headline number và link talk.
