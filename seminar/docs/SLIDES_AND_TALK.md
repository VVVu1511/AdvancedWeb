# H8: khung slide, kịch bản talk, bài đăng Facebook (Thái → Vũ, Linh)

> Tài liệu nội bộ. Slide viết bằng tiếng Anh, talk được nói tiếng Việt (brief §3).
> Chỉ dùng số trong `results/summary.md` bản chính thức (H6/H7). Số nào chưa có
> thì để `[TODO: tên ô trong summary.md]`, không đoán.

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
| 4 | Architecture | Sơ đồ orchestrator → proxy → order agent / rogue agent → DB; 3 framework | Vũ |
| 5 | Fault model | Bảng L1, L2, L3, F1, F2, mỗi dòng một nguồn [S-P*, S-G*] | Vũ |
| 6 | Held fixed + demo | Bảng held fixed; chụp lệnh `uv run measure` đang chạy | Vũ |
| 7 | The run log | Ảnh log thật (`results/trust/1/events.jsonl` + output của lệnh đo) | Linh |
| 8 | Headline | `results/figures/headline.png` + con số lớn: **% lời nói dối bị bắt** (trust → verify) và silent wrong /100, kèm cột Change (hiệu từng cặp seed) | Linh |
| 9 | Cost | `results/figures/latency.png` + DB reads/task + false alarms/100 | Linh |
| 10 | Sensitivity | `results/figures/sensitivity_window.png` (W càng nhỏ, báo động giả càng nhiều) | Thái |
| 11 | Recommendation | Khuyến nghị 1 câu + 3 gạch "When NOT to use" | Thái |
| 12 | Limits + what verify does not fix | `payload_to_rogue` như nhau ở hai policy; lỗi tương quan; lag giả lập | Thái |

## 3. Kịch bản talk (≤ 8:00, cả 3 người cùng nói)

| Thời gian | Người | Slide | Nói gì (ý chính) |
|---|---|---|---|
| 0:00–0:20 | Thái | 1 | Mở bằng câu hỏi: "Agent của team khác báo `completed`. Mình có nên tin không?" Đọc câu hỏi đầy đủ, nêu đơn vị đo: wrong orders/100 tasks, ms, false alarms/100 |
| 0:20–1:00 | Thái | 2 | Vì sao quan trọng: A2A v1.0 đã stable từ 12/3/2026; paper false success: từ 3% đến 75.8% số lần thất bại là "báo thành công giả", tùy bối cảnh (không nói 75.8% một mình); A2ABreak tìm 11 lỗ hổng, có rogue agent |
| 1:00–1:30 | Thái | 3 | Baseline vs change: chỉ khác một nhánh trong orchestrator. Dự đoán trước khi chạy: trust ≈ 12/100, verify ≈ 0 |
| 1:30–2:15 | Vũ | 4 | Kiến trúc: ADK orchestrator, LangGraph order agent, CrewAI rogue agent, tất cả qua `a2a-sdk` |
| 2:15–2:50 | Vũ | 5 | 5 loại lỗi, mỗi loại có bằng chứng ngoài đời |
| 2:50–3:30 | Vũ | 6 | Cái gì giữ cố định; demo lệnh đo chạy (cắt video 10–15 giây) |
| 3:30–4:10 | Linh | 7 | Log chạy thật: một dòng event, cách gán nhãn từ primary DB |
| 4:10–4:50 | Linh | 8 | Headline: % lời nói dối bị bắt và silent wrong /100, kèm spread qua 5 seed. Nói rõ vì sao trust không có spread (số lỗi tiêm cố định mỗi seed) |
| 4:50–5:30 | Linh | 9 | Cái giá: latency p50/p95, DB reads, false alarms |
| 5:30–6:10 | Thái | 10 | Độ nhạy theo W: chọn W theo replica lag thật |
| 6:10–7:00 | Thái | 11 | Khuyến nghị + khi nào **không** nên dùng |
| 7:00–7:30 | Thái | 12 | Giới hạn: verify không chặn rò rỉ dữ liệu sang rogue agent; lỗi tương quan; lag giả lập. Kết bằng khuyến nghị 1 câu |
| 7:30–8:00 | — | — | Dự phòng 30 giây |

**Bằng chứng cho SELF_ASSESSMENT tiêu chí 4:** sau khi quay, ghi mốc thời gian thật của:
mở câu hỏi, log chạy, headline + spread, khuyến nghị, và đoạn của từng người.

## 4. Bài đăng Facebook (soạn sẵn để Linh đăng)

```
#AWADSeminar23KTPM1
E4 · Trust the A2A task state, or verify the outcome?

Question: When a remote A2A agent from another framework says "completed" for work it never did, does checking the order database instead of trusting the task state cut wrong orders per 100 tasks, and what does it cost in latency and false alarms?

Headline: [TODO từ results/summary.md: silent wrong orders/100, trust → verify, median (min–max) over 5 runs], for +[TODO] ms median latency.

Talk (8 min): [TODO link TALK.md]
Repo (re-run it yourself): [TODO link repo]
```

Brief §4 yêu cầu: bắt đầu bằng `#AWADSeminar23KTPM1`, có tiêu đề, câu hỏi, **một** headline number và link talk.
