# ClaudeTaskTracker

Bảng 4 cột (Todo, Doing, Finished, Done) để Claude Code tự làm rõ yêu cầu, chia task, viết code và nộp bằng chứng test. Bạn trả lời câu hỏi và nghiệm thu. Luật chuyển cột nằm trong [docs/SPEC.md](docs/SPEC.md).

## Cần có

- Claude Code và `git` đã cài trên máy

Các bước còn lại làm ngay trong app: đăng nhập Claude, cài GitHub CLI, đăng nhập GitHub, tạo repo.

## Mở app

Mở `ClaudeTaskTracker.app`. Hoặc chạy từ source, cần Node.js 22.12 trở lên:

```bash
npm install
npm start
```

## Dùng lần đầu

1. Bấm "Thêm project" và chọn folder.
2. Làm theo thanh nhắc phía trên bảng cho tới khi nó biến mất. Mở "Cài đặt" để xem lại danh sách lệnh được phép.
3. Bấm "Yêu cầu mới". Câu hỏi của Claude hiện ở mục "Cần trả lời".
4. Khi task sang Finished, mở thẻ, xem tab "Bằng chứng" rồi bấm "Done, merge PR" hoặc "Không đạt".

Nên thử với một repo nhỏ trước. Sau khi merge, folder gốc của bạn không tự đổi, hãy chạy `git pull` khi cần.

## Phát triển

```bash
npm test          # luật chuyển cột và toàn luồng, dùng Claude và GitHub giả
npm run test:ui   # bấm qua giao diện và chụp hình
npm run pack      # đóng gói vào dist/
```

Dữ liệu, log và hình nằm trong `~/Library/Application Support/ClaudeTaskTracker/`.
