# PA#5: kế hoạch làm việc nhóm

**Nhóm:** Phạm Ngọc Thái (23127472), Vũ Văn Vũ (23127543), Nguyễn Phan Hùng Linh (23127081)
**Hạn nộp:** thứ Năm 24/12/2026, 22:00. Nộp muộn tới 2 giờ bị trừ 20%, từ 2 đến 24 giờ bị trừ 50%.
**Giữ deployment sống:** từ 25/12 đến hết 22:00 ngày 31/12, chạy đúng commit có tag `pa5`.
**Nguồn:** rubric PA#5 (PDF trong thư mục này), mục 3 và 4 của brief, code trên `main` tại `ee16c9e`.

## 1. Tóm tắt phân công

| | Vũ | Thái | Linh |
|---|---|---|---|
| **Chủ đề** | Tính năng quanh địa điểm và cộng đồng, post-mortem | Quan sát hệ thống, mọi thứ chạm tới agent | Deployment, lịch trình, so sánh hai chế độ |
| **Phần của tiêu chí 2** | 1, 2, 3, 4, 9 | 5, 8, 10 | 6, 7 |
| **Tiêu chí trọn vẹn** | 5 (post-mortem) | 3 (logs, metrics, traces) | 1 (deployment), 4 (agent và manual) |
| **Điểm phụ trách** (tiêu chí 2 tính 2,5 điểm/phần) | 12,5 + 20 = **32,5** | 7,5 + 20 = **27,5** | 5 + 10 + 15 = **30** |
| **Khối lượng** (S=1, M=2, L=3) | **14** | **14** | **14** |

Tiêu chí 6 (`AI-LOG.md`, 10 điểm) cả ba cùng viết. Thái ít điểm hơn một chút vì phần quan sát khó hơn số điểm của nó.

## 2. Vì sao không ai phải chờ ai

Phần nền trên branch `PA05` đã gỡ sẵn những chỗ dễ kẹt. Chi tiết ở [`docs/pa5-contracts.md`](docs/pa5-contracts.md).

| Chỗ dễ phải chờ | Cách đã gỡ |
|---|---|
| Ai cũng phải sửa `application.mjs`, `server.mjs`, `web-app.mjs` | Tính năng là một file trong `src/features/`, trang là một file trong `public/`. Server tự tìm, menu tự thêm. |
| Tiêu chí 4 (Linh) cần log của tiêu chí 3 (Thái) | Log có cấu trúc, lưu trên `/data`, đã chạy. Linh ghi và đọc sự kiện của mình, không cần dashboard. |
| Dashboard (Thái) cần sự kiện từ màn hình lịch (Linh) | Tên và trường của sự kiện đã chốt ở E1. Thái viết test bằng dòng log mẫu. |
| Một id cho cả lần chạy, ở cả hai chế độ | `POST /runs` đã chạy, và plan của agent nhận luôn id đó. |
| Bài quảng cáo (Vũ) cần tài khoản business và admin (Linh) | Đã có vai trò và hai tài khoản chạy local. |
| Check-in (Vũ) và ghép bạn đồng hành (Thái) cần hồ sơ sở thích | `profiles.get/set` đã chạy và lưu bền. |
| Nút báo lỗi nằm ở màn hình của Linh, trang báo lỗi của Thái | Đã chốt địa chỉ `/report.html?plan=…&stop=…&place=…`. |
| Linh cần dòng log gốc cho 20 lần chạy, trang log là của Thái | `GET /ops/events?id=…` đã chạy, tài khoản admin đọc được ngay. |
| Thái cần báo ngày lễ, mưa, phương án dự phòng trên màn hình của Linh | Thái chỉ điền `notices` (E7). API và màn hình đã hiện sẵn. |
| Thái cần đổi thời tiết, webhook, số plan trên Railway của Linh | Mỗi biến môi trường có một chủ (E8). Ai có token thì tự đặt biến của mình. |
| Vũ không có key của model | Bỏ trống `PA3_INTEGRATION_MODULE`: mọi trang chạy, chỉ trừ agent. |
| Cả ba cùng sửa một bảng trong `PA5.md` và bảng tự chấm | Mỗi người một mục riêng; bảng tổng chỉ Linh điền. |
| Post-mortem cần alert của tiêu chí 3 | SLO chốt ngay ở mục 4, nên viết được phần *Detection* trước khi alert chạy. |

**Hai chỗ vẫn dùng chung, không tránh được:**

- **Railway project token.** Linh gửi trước 12:00 ngày 22/12. Chưa có token thì vẫn làm và thử ở máy được, chỉ chưa thử được trên URL công khai.
- **Chiều 24/12:** gộp code, gắn tag, deploy commit có tag, quay video (mục 6).

## 3. Hiện trạng so với rubric

| Mục | Đã có | Còn thiếu |
|---|---|---|
| TC1 Deployment | Railway, HTTPS, `/healthz`, volume `/data` | Hash của commit, tài khoản business và admin, cách quay lại bản trước, `ACCESS.md` |
| 1. Places | Trang chi tiết có mô tả, giá, giờ mở cửa | **Không hiện ảnh nào** (chỉ có dòng ghi công), không có bản đồ trong trang |
| 2. Accounts | Đăng nhập | Trang sửa sở thích |
| 3. Your places | Chưa có | Toàn bộ |
| 4. Groups | Link mời, tổng nhóm, cap của từng người | Chạy thử bằng tài khoản thứ hai trên deployment |
| 5. Thời tiết, ngày lễ | Luật mưa trên 60% | **File thời tiết cố định của deployment hết hạn ngày 22/12**; agent không dùng ngày lễ; bảng ngày lễ **không có 01/01/2027** |
| 6. Both modes | Chỉ có agent | Chế độ thủ công |
| 7. Editing together | Lịch đã Save thì khoá | Sửa chung, cảnh báo khi trùng |
| 8. Report a problem | Chưa có | Form, danh sách, liên kết tới log |
| 9. Posts | Chưa có | Toàn bộ |
| 10. Companions | Chưa có | Toàn bộ |
| TC3 | Log sự kiện (phần nền) | Tra cứu log, trace, dashboard, SLO, alert đã từng kêu, chi phí model |
| TC4 | `POST /runs` (phần nền) | Các sự kiện còn lại, ô chọn điểm xuất phát trên form, 20 lần chạy |
| TC5 | Có sự cố thật với đủ bằng chứng (mục 5) | Bài viết |

Brief gợi ý thứ tự cắt khi thiếu thời gian (bài quảng cáo, điểm ghép bạn, sửa chung), nhưng **gợi ý đó không phải quyết định cắt**. Chỉ được bỏ phần nào khi product owner đã đăng quyết định dưới bài hỏi đáp. Trong repo chưa có quyết định nào, nên kế hoạch làm đủ cả 10 phần.

## 4. Quyết định chung

1. **Code ở `PA05/`.** `PA5.md` nằm ở gốc repo như rubric yêu cầu. Các đường dẫn `docs/…` trong rubric nằm trong `PA05/docs/`.
2. **Nhánh:** mỗi người tách `PA05-<Tên>-<việc>` từ `PA05`, mở PR vào `PA05`, gộp bằng merge commit. PR nhỏ, xong phần nào gộp phần đó. Không squash, rebase hay force-push.
3. **SLO:** ít nhất **90%** lượt yêu cầu lập plan trả về kết quả trong **60 giây**, tính trong 24 giờ gần nhất, khi có từ 3 lượt trở lên. Lượt lỗi tính là không đạt. Alert kêu khi dưới 90%. Kiểm tra sau mỗi lượt chạy, không dùng bộ hẹn giờ.
4. **Dữ liệu người dùng:** không ghi tên, email hay user id vào log sự kiện. Lộ tên hoặc email trong prompt được log, hoặc lộ key, là tiêu chí 3 tối đa 4 điểm.
5. **Bài đăng, review, báo lỗi không bao giờ đi vào prompt.** Ghép bạn đồng hành chỉ gửi sở thích theo nhãn.
6. **Không sửa** `shared-data/` và `travel-eval/`.

## 5. Việc của từng người

### VŨ

| ID | Việc | Cỡ | Xong khi |
|---|---|:-:|---|
| V1 | **Địa điểm:** ảnh và bản đồ trong trang chi tiết | M | Trang có ảnh thật kèm ghi công, bản đồ có ghim, menu có giá. Ảnh lưu trong `public/images/`. 84 địa điểm có ảnh trên Wikimedia Commons; nơi còn lại dùng ảnh đại diện theo loại. Không dùng ảnh ghi giấy phép "chưa rõ". |
| V2 | **Hồ sơ:** `/profile` và trang sửa sở thích | S | Đổi sở thích, tải lại trang và khởi động lại server vẫn còn; plan tiếp theo dùng sở thích mới. |
| V3 | **Địa điểm của tôi:** `/my-places`, `/reviews` | L | Thêm vào danh sách muốn đi, check-in, thấy trên bản đồ đã đi. Review 1–5 sao khi chưa check-in bị từ chối (`403`), có check-in thì được. Kiểm tra ở backend. |
| V4 | **Nhóm:** thử trọn luồng mời | S | Tài khoản thứ hai mở link, vào nhóm, tự đặt cap. Thử bằng một nhóm mới, vì bốn tài khoản member đầu đã ở sẵn trong nhóm demo. Sửa câu chữ còn ghi "PA#3 test accounts". |
| V5 | **Bài đăng:** `/posts` | L | Bài khoảnh khắc hiện ngay. Bài quảng cáo chỉ business tạo được, chờ admin duyệt mới hiện. Thích và bình luận. Người không phải admin duyệt thì nhận `403`. |
| V6 | **Post-mortem** | L | Đủ 7 mục, mỗi mốc giờ có bằng chứng. Xem bên dưới. |
| V7 | **CI:** đưa `PA05 test` vào required check của `main`; thêm lịch chạy hằng ngày với model thật | S | Lịch chạy này cũng là một follow-up của post-mortem, vì nó đổi cách phát hiện sự cố. **Làm bằng một PR nhỏ thẳng vào `main` trong ngày 23/12:** GitHub chỉ chạy `schedule` từ nhánh mặc định, nên nếu chờ gộp `PA05` thì tới hạn chưa có lượt chạy nào làm bằng chứng. |

**Sự cố nên chọn cho V6: gate mất model ngày 17/12/2026.** Các mốc sau đã được kiểm tra với git và GitHub Actions khi lập kế hoạch:

| Giờ (UTC+7) | Việc | Bằng chứng |
|---|---|---|
| 14/12 19:02 | Thêm luật `MODEL_NOT_USED`: gate phải đỏ khi model không chấm điểm | `6a5108f`, `401b746` |
| 17/12 09:21 | Gate đỏ, 6/6 plan do code chấm | run 49958539922, lần 1 |
| 17/12 09:45 | Chạy lại, vẫn đỏ | run 49958539922, lần 2 |
| 17/12 11:06 | Chuyển sang Gemini | `a9f937a` |
| 17/12 11:08 | Gate xanh | run 49973272555 |
| 17/12 11:16 và 11:18 | Đỏ lại, mỗi lần một plan; artifact cho thấy `503 UNAVAILABLE` | run 49974337665, 49974680905, `c32094f` |
| 17/12 13:08 | Thêm retry, gate xanh | `3ff72f2`, run 49989389212 |

- **Làm trước tiên:** artifact chứa dòng lỗi 503 của run 49974680905 **hết hạn 11:19 ngày 31/12**, ngay trong thời gian chấm. Tải về và chép các dòng liên quan vào `PA05/docs/postmortem/evidence/`.
- **Lỗ hổng bằng chứng:** câu "credit balance is too low" hiện chỉ có trong `PA04/AI-LOG.md`, log của run không in ra. Cần ảnh từ trang Anthropic hoặc log gốc. Không có thì ghi rõ là không còn giữ.
- **Cần tìm thêm:** deployment có bị ảnh hưởng trước khi chuyển sang Gemini không (hỏi Linh log Railway). Không biết thì viết là không biết.
- **Dự phòng:** sự cố 21/12, CI đỏ vì test dùng đồng hồ thật (run 50745959348, sửa ở `2b61a4f` và `a6a03e4`). Bằng chứng gọn hơn nhưng ảnh hưởng nhỏ hơn.

### THÁI

| ID | Việc | Cỡ | Xong khi |
|---|---|:-:|---|
| T1 | **Trace đầy đủ từ agent:** thời lượng từng tool và model call, từng lượt sửa, validator cuối, token và chi phí | L | Mọi sự kiện của Thái ở E1 có thật trong log của một lần chạy. |
| T2 | **Tra cứu log và trace:** `/ops` | M | Nhập một id ra mọi dòng log, và cây các bước của lần chạy. Chỉ đọc; người chấm vào được, khách không vào được. |
| T3 | **Dashboard** | M | Đủ 8 chỉ số của rubric: plan mỗi giờ, p50 và p90, tỷ lệ tool call đúng cấu trúc, số lượt sửa, violation bị chặn, lượt chạm giới hạn 12 call hoặc 90 giây, lỗi và timeout của model, chi phí so với hạn mức. |
| T4 | **SLO và alert** | M | Alert theo mục 4 gửi ra ngoài (ví dụ Discord), có lịch sử, và **đã kêu ít nhất một lần** với giờ khớp log. Nếu cố ý gây lỗi để thử thì ghi rõ. |
| T5 | **Thời tiết và ngày lễ** | M | Dùng dự báo trực tiếp, thêm lễ 01/01/2027, ngày lễ có ảnh hưởng tới plan và hiện cho người dùng. Có một ngày mưa cố định để thử. |
| T6 | **Báo lỗi:** `/reports` | S | Chọn điểm dừng và loại lỗi (đóng cửa, sai giá, quá xa, không hợp); hiện trong danh sách, có link tới log của lần chạy đó. |
| T7 | **Bạn đồng hành:** `/companions` | M | Chỉ người đã đồng ý mới hiện. Có điểm ghép do AI chấm từ sở thích, có chặn và báo cáo. Người bị chặn không thấy nhau nữa. |

- **T1:** gói miễn phí của Gemini có giá 0 đồng, nên ghi cả số tiền thật (0) và chi phí quy đổi theo giá niêm yết. Đừng để trống ô chi phí.
- **T1:** web hiện chưa có phương án chấm bằng code khi model lỗi, chỉ lệnh agent có. Gemini bận đúng lúc người chấm bấm thì plan trả `502`. Nên bật phương án này cho web và báo rõ trên màn hình.
- **T1:** mỗi tài khoản chỉ được 5 plan một giờ. Người chấm thử plan cho nhóm, ngày mưa, ngày lễ, rồi lặp lại một yêu cầu, nên dễ gặp `429`. Trước tuần chấm đặt `ATP_PLAN_QUOTA` cao hơn, sau khi đối chiếu với hạn mức của Gemini key.
- **T1:** trace phải có lần chạy validator cuối cả khi người chấm chưa bấm Save. Ghi `validator.final` khi dựng xong lịch, và ghi lại lúc Save.
- **T5 (đã sửa lời khuyên cũ):** bản trước khuyên gọi `forecast_days=16`. Lời khuyên đó sai: đề bài nói dự báo 7 ngày, và agent chỉ dùng dự báo trong 7 ngày kể từ hôm lập plan. Bảng dài hơn sẽ làm validator từ chối cơn mưa mà agent chưa từng kiểm tra. Vì vậy giữ mặc định 7 ngày; ngày lễ 01/01 không cần dự báo vì lấy từ bảng ngày lễ.
- **T5:** tháng 12 là mùa khô nên ngày mưa thật có thể không rơi vào lúc chấm. Đặt `ATP_SAMPLE_RAIN_DATE=2026-12-31` để có mưa mẫu chiều **31/12**, ngày nằm trong tầm dự báo của cả tuần chấm. Màn hình và `PA5.md` phải ghi rõ đây là dự báo mẫu. Vào ngày quay video 24/12 dự báo chỉ tới 30/12, nên chưa thấy mưa của 31/12: trong video hãy lập plan cho ngày lễ **01/01/2027**, không phụ thuộc dự báo.

### LINH

| ID | Việc | Cỡ | Xong khi |
|---|---|:-:|---|
| L1 | **Deployment:** `/version`, script deploy, tài khoản chấm, quay lại bản trước, `ACCESS.md` | L | `/version` trả đúng hash. Một lệnh deploy. **Đã thử thật** việc quay lại bản trước. Mỗi vai trò đăng nhập được. |
| L2 | **Chế độ thủ công:** `/manual-plans` | L | Tự chọn địa điểm, kéo thả thứ tự, chọn món. Cùng dữ liệu và cùng `validateForSave`. |
| L3 | **Sửa chung** | L | Thành viên nhóm sửa được lịch đã Save. Mỗi lần sửa gửi kèm số phiên bản; phiên bản cũ thì nhận `409` và thấy thay đổi của người kia. Bản sửa vẫn qua validator. |
| L4 | **Sự kiện và form:** các sự kiện của Linh ở E1, ô điểm xuất phát, link báo lỗi | S | Một lần chạy ở mỗi chế độ có đủ dòng log từ lúc mở tới Save. |
| L5 | **10 yêu cầu, hai chế độ:** `docs/manual-vs-agent.md` | L | 20 lần chạy trên deployment, thời gian lấy từ log, kèm dòng log gốc, trung vị của agent ÷ manual, và ít nhất một yêu cầu agent thua kèm lý do. |
| L6 | **Đóng gói:** tag, bảng tự chấm, zip | S | Theo danh sách ở mục 6. |

- **L1:** `railway up` không gửi kèm hash của git. Script cần đặt hash vào một biến môi trường trước khi deploy; kiểm tra bằng `/version`.
- **L1:** đặt tài khoản chấm bằng `ATP_ACCOUNTS_JSON`. Giữ bốn `userId` cũ và để chúng đứng đầu; sai một id là **server không khởi động được**, vì nhóm demo trên `/data` đang dùng chúng. Thử file này ở máy trước khi đặt lên Railway.
- **L1:** **đừng lấy PA04 làm bản để quay lại.** Đã thử: khi nhóm demo có người thứ năm vào, code PA04 từ chối khởi động. Deploy `PA05` ít nhất hai lần trước tag, và quay lại bản `PA05` liền trước.
- **L1:** cấu hình health check của Railway vào `/healthz`, để một bản lỗi không thay được bản đang chạy.
- **L1:** kiểm tra hạn mức Railway còn đủ tới 31/12.
- **L5:** chỉ cần L1, L2 và L4, đều là việc của Linh. Làm **trước L3**, vì L5 đáng 15 điểm còn L3 khoảng 2,5.
- **L5:** ngày đi phải **từ 02/01/2027 trở đi**. Server từ chối chuyến đi trong quá khứ, nên nếu dùng dev set (14–24/12) thì người chấm không lặp lại được.
- **L5:** 5 yêu cầu chạy agent trước, 5 yêu cầu chạy thủ công trước. Mỗi tài khoản chỉ được 5 plan một giờ, nên dùng ít nhất hai tài khoản. Ghi tên người chạy và việc họ đã thấy yêu cầu hay chưa.

## 6. Lịch

| Thời điểm | Vũ | Thái | Linh |
|---|---|---|---|
| **Thứ Ba 22/12**, trước 12:00 | Tách nhánh; cứu artifact (V6) | Tách nhánh | Tách nhánh; gửi riêng Railway project token cho hai bạn |
| **Thứ Ba 22/12** | V2, V3 | T1, T5 | L4, L1, L2 |
| **Thứ Tư 23/12**, tới 18:00 | V7, V5, V1 | T2, T3, T7 | L5 |
| **Thứ Tư 23/12**, tối | V6, V4; mở PR nháp `PA05` → `main` | T4, T6 | L3 |
| **Thứ Năm 24/12**, tới 12:00 | Xong tài liệu | Xong tài liệu | L3, xong tài liệu |

Token để cả ba tự deploy và tự thử phần của mình. **Chỉ deploy nhánh `PA05` sau khi đã gộp, không deploy nhánh cá nhân:** chỉ có một URL, nên deploy nhánh cá nhân sẽ gỡ mất phần của hai người kia. Mỗi lần deploy làm mọi người bị đăng xuất, nên nhắn nhóm trước, nhất là khi Linh đang chạy L5.

**Chiều 24/12, phần duy nhất làm chung:**

1. **12:00:** đóng băng code. Mọi PR đã vào `PA05`, không còn `TODO` trong `PA5.md` ngoài link video.
2. **13:00:** PR `PA05` vào `main` (đã mở nháp từ tối 23/12), đủ 7 check xanh, một người khác duyệt, gộp. `PA04 eval gate` gọi Gemini thật, từng đỏ vì `503`; đỏ vì lý do đó thì chạy lại.
3. **14:00:** gắn tag `pa5` lên commit đó, push tag, deploy đúng tag. `/version` phải trùng `git rev-parse pa5^{commit}`.
4. **14:30:** Linh quay một video liền mạch, tối đa 12 phút: 10 phần của tiêu chí 2 và một lần agent chạy cho nhóm. Vũ và Thái thử các tài khoản trong `ACCESS.md` từ máy khác.
5. **16:00:** thêm link video vào `PA5.md` bằng một commit **sau** tag. Commit này cũng phải qua PR, một người duyệt và đủ check, nên cả ba cần có mặt. Rubric yêu cầu quay sau khi gắn tag, nên không thể khác. Không dời tag, không deploy lại.
6. **17:00:** chốt bảng tự chấm. Tổng điểm phải trùng tên file zip.
7. **18:00:** nộp `23127081-23127472-23127543_<tổng>.zip`, có `.git` và `ACCESS.md`, từ tài khoản `@student.hcmus.edu.vn`.

**25/12 đến 31/12:** không đổi gì trên deployment. Mỗi ngày một người mở URL và thử một plan: Vũ 25 và 28, Thái 26 và 29, Linh 27, 30 và 31.

## 7. Ai được sửa file nào

Mọi file trong `src/`, `public/`, `config/`, `data/`, `scripts/`, `bin/` đều có đúng một chủ.

| Người | File |
|---|---|
| Vũ | `src/features/{profile,my-places,reviews,posts}.mjs`; `src/{profiles,places-api,place-data,catalog,groups,groups-api}.mjs`; `public/{place,search,groups}*`, `public/{place-search,group-view}.mjs`, `public/images/`, các trang mới của mình; `data/`; `docs/postmortem/`; `.github/workflows/` |
| Thái | `src/features/{ops,reports,companions}.mjs`; `src/{event-log,slo-alert,ops-metrics,companion-match,team-integration,open-meteo,trip-request,spending,eval-format,plan-cli}.mjs`, `src/{agent,model,weather,plan-}*`, `src/{gemini,claude}-model.mjs`; `public/{ops,report,companions}*`, `public/page-session.mjs`; `bin/`, `scripts/`, `evals/`; `docs/agent.md` |
| Linh | `src/features/{runs,version,manual-plans}.mjs`; `src/{run-registry,feature-registry,application,server,server-config,web-app,http,session-api,confirmation-api,final-save-api,json-map-store,path-segment,vn-time}.mjs`; `public/{index.html,app.js,styles.css}`, `public/{nav,schedule-form,trip-request-form,session-generation}.mjs`, trang thủ công; `config/`, `Dockerfile`, `.env.example`, `package.json`, `package-lock.json`; `docs/{deployment,manual-vs-agent}.md` |
| Theo mục | `PA5.md`, `AI-LOG.md`, `SELF_ASSESSMENT_REPORT.md`: chỉ sửa mục của mình |

Test đi theo file mà nó kiểm tra. Cần đổi file của người khác thì nhắn chủ file. Không thêm thư viện npm nếu chưa hỏi nhóm.

## 8. Rủi ro

| Rủi ro | Cách xử lý | Ai |
|---|---|---|
| Deployment sập trong tuần chấm: tiêu chí 1 còn 0–4 điểm | Không deploy sau tag, thử mỗi ngày, kiểm tra hạn mức Railway | Linh |
| Gemini hết lượt miễn phí nếu CI và deployment dùng chung một Google project | Kiểm tra key đang dùng; cho deployment một key từ project riêng | Linh |
| Deploy lỗi vì `/data` cũ không khớp code mới | Chỉ thêm trường, không đổi tên hay xoá (E9) | Cả nhóm |
| `events.jsonl` được giữ hết trong bộ nhớ | Đủ cho tuần chấm; theo dõi dung lượng `/data` | Thái |
| Không kịp phần nào đó | Báo nhóm trước 18:00 ngày 23/12; ghi thật vào *What we did not manage* | Cả nhóm |
| Tự chấm cao hơn thực tế trên 10 điểm: bị trừ 3–10 | Không có bằng chứng thì không nhận điểm | Cả nhóm |
