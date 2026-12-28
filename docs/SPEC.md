# ClaudeTaskTracker: Đặc tả

Phiên bản 0.2, ngày 28/12/2026. Khớp với bản app 0.1.0.

## 1. Mục tiêu

App macOS quản lý các task lập trình do Claude tạo và thực hiện. Người dùng đưa yêu cầu, trả lời câu hỏi và nghiệm thu. Claude làm rõ yêu cầu, chia task và viết code. App mở PR, chạy test và lưu bằng chứng.

Nguyên tắc chính: **app quyết định việc chuyển cột, không phải Claude.** Claude chỉ gửi yêu cầu chuyển. App kiểm tra điều kiện và từ chối kèm lý do nếu chưa đạt.

Bản đầu không gồm: chạy song song nhiều task, nhiều người dùng, đồng bộ cloud, git host ngoài GitHub.

## 2. Khái niệm

| Tên | Ý nghĩa |
|---|---|
| Project | Một folder trên máy, là một git repo có remote GitHub |
| Requirement | Yêu cầu gốc của người dùng, được chia thành nhiều task |
| Task | Một thẻ trên bảng, ứng với một nhánh và một PR |
| AC | Acceptance criteria, viết dạng Given / When / Then |
| TC | Test case, luôn thuộc về ít nhất một AC |
| Evidence | Hình ảnh và log gắn với một TC và một commit |
| Question | Câu hỏi của Claude, chờ người dùng trả lời trên app |

## 3. Vòng đời task

```mermaid
stateDiagram-v2
    [*] --> Todo: Claude tạo task
    Todo --> Doing: Cổng 1 đạt, tự động
    Doing --> Finished: Cổng 2 đạt, tự động
    Finished --> Done: Cổng 3 đạt và người dùng bấm Done
    Doing --> Todo: Yêu cầu sai hoặc thay đổi
    Finished --> Doing: Nghiệm thu không đạt
    Finished --> Todo: Người dùng đổi yêu cầu
    Done --> [*]
```

Nhãn phụ trên thẻ:

| Cột | Nhãn có thể có |
|---|---|
| Todo | Đang làm rõ, Cần trả lời, Đang rà soát, Sẵn sàng, Tạm giữ, Chờ task khác |
| Doing | Đang chạy, Cần trả lời, Chờ cấp quyền, Lỗi |
| Finished | Chờ nghiệm thu, Merge lỗi |
| Done | Đã merge |

## 4. Cổng 1: Todo → Doing

Tự động chuyển khi **tất cả** điều kiện đạt và chưa có task nào khác đang chạy.

| Mã | Điều kiện | Cách kiểm tra |
|---|---|---|
| G1-1 | Không còn câu hỏi chưa trả lời | App |
| G1-2 | Có ít nhất một AC, đủ Given / When / Then | App |
| G1-3 | Mỗi AC có ít nhất một TC | App |
| G1-4 | Mỗi TC có: điều kiện đầu, các bước, kết quả mong đợi, cách chạy, loại bằng chứng | App |
| G1-5 | Đã kết luận có cần workflow hay không, kèm lý do. Nếu cần thì có sơ đồ Mermaid hiển thị được | App |
| G1-6 | Yêu cầu không mập mờ, vô lý hoặc mâu thuẫn | Phiên rà soát độc lập |
| G1-7 | Các task phụ thuộc đã Done | App |
| G1-8 | Người dùng không bật "Tạm giữ" | App |

**Khi nào cần workflow.** Cần khi có ít nhất một dấu hiệu: từ hai vai trò hoặc hệ thống trở lên; có rẽ nhánh nghiệp vụ; đối tượng có nhiều trạng thái; có xử lý bất đồng bộ, thử lại hoặc hoàn tác.

**Rà soát độc lập (G1-6).** Phiên Claude viết yêu cầu không được tự chấm bài của mình. App mở một phiên khác, chỉ có quyền đọc, để tìm:

- Từ không đo được, ví dụ "nhanh", "đẹp", "hợp lý".
- Mâu thuẫn giữa các AC, với task khác hoặc với code hiện có.
- Trường hợp thiếu: dữ liệu rỗng, lỗi, giới hạn, quyền truy cập.
- Yêu cầu không làm được hoặc không kiểm chứng được.

Mỗi vấn đề trở thành một Question hoặc một chỗ phải sửa. Sau 3 vòng vẫn chưa đạt, app dừng và hỏi người dùng.

Khi task sang Doing, app **khóa** phiên bản yêu cầu, AC và TC. Claude không được sửa chúng để test dễ qua hơn. Muốn sửa, task phải quay về Todo và qua lại Cổng 1.

## 5. Cổng 2: Doing → Finished

| Mã | Điều kiện | Cách kiểm tra |
|---|---|---|
| G2-1 | Có PR đang mở từ nhánh của task | App đọc từ GitHub |
| G2-2 | Mọi TC đã khóa đều có kết quả | App |
| G2-3 | Mọi TC đều đạt | App |
| G2-4 | Mỗi TC có ít nhất một hình | App |
| G2-5 | Kết quả và hình thuộc đúng commit mới nhất của PR | App so commit SHA |
| G2-6 | Bộ test sẵn có của project vẫn đạt | App |
| G2-7 | PR không xung đột với nhánh chính | App đọc từ GitHub |
| G2-8 | Có tóm tắt thay đổi | App |

**Bằng chứng**

| Loại TC | Hình cần có |
|---|---|
| Có giao diện | Hình PNG hoặc JPG do test lưu vào thư mục `CTT_EVIDENCE_DIR` trong chính lần chạy đó |
| Không có giao diện | Hình terminal, gồm lệnh, kết quả và exit code |

**App tự chạy lệnh test**, không nhận lời báo "đã đạt" của Claude. App tạo hình terminal từ output thật của lần chạy đó và lưu kèm log gốc.

TC không thể tự động hóa phải ghi lý do từ Cổng 1. Claude nộp hình, thẻ ghi rõ "Claude tự báo", và người dùng xác nhận riêng TC đó ở Cổng 3.

Nếu có commit mới, kết quả cũ hết hiệu lực và phải chạy lại.

## 6. Cổng 3: Finished → Done

| Mã | Điều kiện | Cách kiểm tra |
|---|---|---|
| G3-1 | Danh sách TC đã chạy khớp hoàn toàn với danh sách đã khóa, không thiếu, không thừa | App |
| G3-2 | Mỗi AC có đủ TC đạt và hình tương ứng | App |
| G3-3 | Commit của PR vẫn là commit đã test | App |
| G3-4 | Các TC "Claude tự báo" đã được xác nhận | Người dùng |
| G3-5 | Người dùng bấm Done | Người dùng |
| G3-6 | Merge PR thành công | App |

Nút Done chỉ sáng khi G3-1 đến G3-4 đạt. Merge thất bại thì thẻ ở lại Finished với nhãn "Merge lỗi".

Màn hình nghiệm thu hiển thị bảng đối chiếu:

| AC | Test case | Mong đợi | Thực tế | Kết quả | Hình |
|---|---|---|---|---|---|
| AC-1 | TC-1.1 | Báo lỗi "Email không hợp lệ" | Như mong đợi | Đạt | Xem |

Khi từ chối, người dùng phải ghi lý do và chọn: **làm sai yêu cầu** (về Doing) hoặc **đổi yêu cầu** (về Todo).

## 7. Luồng sử dụng

1. Người dùng thêm project bằng cách chọn folder.
2. Người dùng nhập yêu cầu trong app. App mở phiên phỏng vấn.
3. Câu hỏi hiện trên app. Người dùng trả lời đến khi rõ.
4. Claude tạo các task kèm AC, TC và workflow.
5. App rà soát, tự chuyển task đạt điều kiện sang Doing và mở phiên thực hiện.
6. Claude viết code trên nhánh riêng, yêu cầu app mở PR và chạy test.
7. Cổng 2 đạt, thẻ sang Finished và app gửi thông báo.
8. Người dùng xem bảng đối chiếu rồi bấm Done. App merge PR và chạy task tiếp theo.

**Khi Claude cần hỏi giữa chừng:** Claude lưu câu hỏi và kết thúc lượt. Có câu trả lời, app tiếp tục đúng phiên cũ. Nếu câu trả lời làm thay đổi AC, task về Todo. Trong lúc chờ, app được chạy task sẵn sàng khác vì mỗi task có thư mục làm việc riêng.

## 8. Giao diện

- **Thanh bên:** danh sách project, số câu hỏi đang chờ của từng project.
- **Thanh nhắc cài đặt:** hiện bước còn thiếu kèm nút xử lý ngay trong app (đăng nhập Claude, cài và đăng nhập GitHub CLI, tạo repo, đẩy nhánh chính).
- **Bảng:** 4 cột. Thẻ gồm mã, tiêu đề, nhãn, số TC đạt trên tổng, link PR.
- **Chi tiết task:** các tab Yêu cầu, AC và TC, Workflow, Bằng chứng, Nhật ký.
- **Hộp câu hỏi:** gom mọi câu hỏi và yêu cầu cấp quyền vào một chỗ.
- **Danh sách điều kiện:** mỗi thẻ cho thấy cổng tiếp theo còn thiếu gì.
- **Điều khiển:** Tạm giữ, Dừng, Chạy lại, Tạm dừng toàn bộ.

Người dùng không kéo thẻ để vượt cổng. Thả thẻ vào cột chưa đủ điều kiện sẽ hiện các mục còn thiếu.

## 9. Kiến trúc

```mermaid
flowchart LR
    User[Người dùng] --> UI[Giao diện Electron]
    UI --> Core[Bộ luật chuyển cột]
    Core --> DB[(SQLite)]
    Core --> Runner[Bộ chạy phiên và test]
    Runner -->|claude -p| Claude[Claude Code]
    Claude -->|MCP qua HTTP nội bộ| MCP[MCP server trong app]
    MCP --> Core
    Runner --> Git[git và gh]
    Git --> GitHub[GitHub]
```

- App viết bằng Electron. Bản nháp trước chọn SwiftUI; đổi để có thể chạy và kiểm thử toàn bộ luồng trước khi giao.
- Mỗi task dùng một git worktree và nhánh `task/<mã>-<tên-ngắn>`.
- MCP server chỉ nghe ở `127.0.0.1`, yêu cầu token, kiểm tra `Host` và từ chối request có `Origin`.
- Mỗi phiên có token riêng, chỉ thao tác được trên project và task của phiên đó.
- Dữ liệu và hình lưu trong `~/Library/Application Support/ClaudeTaskTracker/`, không đưa vào repo.

### Tool MCP

| Tool | Tác dụng | Phiên được dùng |
|---|---|---|
| `get_context` | Đọc yêu cầu, task, câu trả lời và nhận xét | Mọi phiên |
| `ask_user` | Tạo câu hỏi, trả về ngay, không chờ | Phỏng vấn, thực hiện |
| `create_tasks` | Tạo task kèm AC, TC, workflow, phụ thuộc | Phỏng vấn |
| `update_task_spec` | Sửa đặc tả khi task còn ở Todo | Phỏng vấn |
| `submit_review` | Nộp kết quả rà soát G1-6 | Rà soát |
| `open_pr` | App push nhánh của task và tạo hoặc cập nhật PR | Thực hiện |
| `run_test_cases` | Yêu cầu app chạy TC và lưu bằng chứng | Thực hiện |
| `attach_evidence` | Nộp hình cho TC, app gắn commit SHA | Thực hiện |
| `request_finish` | Yêu cầu qua Cổng 2, trả về mục còn thiếu | Thực hiện |
| `return_to_todo` | Trả task về Todo kèm lý do | Thực hiện |

Không có tool nào để chuyển sang Done hoặc merge.

### Dữ liệu chính

| Bảng | Nội dung |
|---|---|
| projects | Folder, nhánh chính, lệnh được phép, lệnh test chung, model |
| requirements | Yêu cầu gốc và trạng thái phỏng vấn |
| tasks | Cột, phiên bản đặc tả, nhánh, worktree, PR, commit đã test |
| task_dependencies | Task nào phải xong trước |
| task_specs | Đặc tả theo phiên bản (mô tả, workflow, AC, TC) và thời điểm khóa |
| test_runs | Kết quả từng lần chạy, gắn với TC, phiên bản đặc tả và commit |
| evidence | Đường dẫn hình và mã SHA-256 để phát hiện hình bị sửa |
| questions | Câu hỏi, yêu cầu cấp quyền và câu trả lời |
| sessions | Phiên Claude: loại, ID để nối lại, trạng thái |
| events | Nhật ký của task |

## 10. Quyền và an toàn

- Claude được sửa file trong worktree của task và chạy các lệnh trong danh sách cho phép của project.
- Lệnh ngoài danh sách hiện trên app để người dùng cho phép một lần, luôn cho phép hoặc từ chối.
- Phiên Claude bị chặn dùng `git push` và `gh`. App tự push và chỉ push nhánh của task. Chặn theo tên lệnh có thể bị lách, nên cần bật thêm branch protection trên GitHub.
- Lệnh trong TC cũng phải thuộc danh sách cho phép, vì app sẽ tự chạy chúng.
- Mỗi lượt chạy của Claude giới hạn 250 bước, mỗi test case giới hạn 10 phút. Vượt giới hạn thì dừng và báo.
- Lệnh được phép như `npm test` vẫn chạy code do Claude viết, với quyền của tài khoản máy bạn.

## 11. Xử lý lỗi

| Tình huống | Hành vi |
|---|---|
| App tắt khi task đang chạy | Khi mở lại, nối phiên cũ. Không nối được thì mở phiên mới từ trạng thái đã lưu |
| Hết hạn mức Claude | Dừng, giữ nguyên cột, cho phép chạy lại |
| Test thất bại nhiều lần | Sau 3 lần, tạo câu hỏi cho người dùng |
| PR xung đột | Claude cập nhật nhánh và chạy lại toàn bộ TC |
| Người dùng tự sửa PR | Bằng chứng cũ hết hiệu lực |
| Chưa đăng nhập Claude | Thẻ có nút đăng nhập. Đăng nhập xong, app tự chạy lại các thẻ bị dừng vì lý do này |
| Chưa có remote hoặc chưa đăng nhập `gh` | Thanh nhắc có nút xử lý. Tạo repo mặc định là riêng tư và bị chặn nếu có file nghi chứa mật khẩu hoặc khóa |

## 12. Nghiệm thu bản đầu

| AC | Nội dung | Test case |
|---|---|---|
| AC-1 | Task thiếu bất kỳ điều kiện G1 nào không sang Doing | TC-1: lần lượt bỏ từng điều kiện, thẻ ở lại Todo và hiện đúng mục thiếu |
| AC-2 | Task đủ điều kiện tự sang Doing | TC-2: trả lời câu hỏi cuối cùng, rà soát đạt, thẻ tự chuyển và phiên bắt đầu |
| AC-3 | Không sửa được AC, TC khi đang Doing | TC-3: gọi `update_task_spec`, app từ chối và dữ liệu không đổi |
| AC-4 | Thiếu PR, kết quả hoặc hình thì không sang Finished | TC-4: bỏ từng mục, `request_finish` trả về đúng mục thiếu |
| AC-5 | Commit mới làm bằng chứng cũ hết hiệu lực | TC-5: thêm commit sau khi test, Cổng 2 và Cổng 3 đều chặn |
| AC-6 | Chỉ người dùng chuyển được sang Done | TC-6: danh sách tool MCP không có thao tác Done hoặc merge |
| AC-7 | Bấm Done thì PR được merge | TC-7a: merge thành công, thẻ sang Done. TC-7b: merge lỗi, thẻ ở lại Finished |
| AC-8 | Câu trả lời đánh thức đúng phiên | TC-8: trả lời trên app, phiên cũ chạy tiếp với câu trả lời đó |
| AC-9 | Request không có token bị từ chối | TC-9: gọi MCP server không token, nhận lỗi 401 |

## 13. Trạng thái kiểm thử

| Phần | Cách đã kiểm thử |
|---|---|
| Ba cổng và bộ lọc lệnh | Unit test cho từng điều kiện |
| Toàn luồng | Git thật, Claude và GitHub giả: phỏng vấn, rà soát, thực hiện, từ chối, merge lỗi, dừng, mở lại app |
| Giao diện | Bấm qua toàn luồng trong cửa sổ Electron trên Linux |
| Claude Code thật | Nhận tham số, kết nối MCP server, thấy đúng tool |
| **Chưa kiểm thử** | Claude thật làm một task, PR trên GitHub thật, chạy trên macOS |

## 14. Quyết định đã áp dụng

| Mã | Quyết định |
|---|---|
| A1 | Mỗi task có nhánh, worktree và PR riêng trên GitHub |
| A2 | Claude được sửa file và chạy lệnh trong danh sách cho phép, lệnh khác phải hỏi |
| A3 | Máy cần có Claude Code, `git` và `gh`. Không cần Xcode |
| A4 | Hình terminal do app tạo từ output thật |
| A5 | Mọi TC phải đạt, không có ngoại lệ |
| A6 | Task phụ thuộc chỉ chạy sau khi task trước đã Done |
| A7 | Merge kiểu squash và xóa nhánh sau khi merge |
