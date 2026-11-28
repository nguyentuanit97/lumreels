<p align="center">
  <a href="https://reels.lumtek.net"><img src="docs/img/readme/banner.jpg" alt="LumReels: gõ nội dung, chọn 1 mẫu phong cách, AI viết cảnh bằng code và xuất video dọc 9:16" width="100%"></a>
</p>

<p align="center"><a href="README.md">English</a> · <b>Tiếng Việt</b></p>

<p align="center">
  <a href="https://reels.lumtek.net"><img alt="Xem các mẫu" src="https://img.shields.io/badge/xem_m%E1%BA%ABu-reels.lumtek.net-ff4f6d?style=for-the-badge"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-a46bff?style=for-the-badge"></a>
  <img alt="Node 22+" src="https://img.shields.io/badge/node-22%2B-3c873a?style=for-the-badge&logo=node.js&logoColor=white">
  <img alt="MCP" src="https://img.shields.io/badge/MCP-s%E1%BA%B5n_s%C3%A0ng-111?style=for-the-badge">
</p>

<p align="center">
  <b>LumReels</b> biến một đoạn chữ thành video dọc 1080×1920 theo một trong hơn 100 mẫu phong cách (mỗi tuần thêm mẫu mới).<br>
  Không cắt ghép footage, không kho template kéo thả: AI đọc bản mô tả phong cách rồi <b>viết một cảnh HTML/SVG/WebGL mới</b>, máy render ra MP4 có nhạc, tiếng động và giọng đọc tiếng Việt hoặc tiếng Anh.
</p>

<p align="center">
  <img src="docs/img/readme/demo.webp" alt="6 video dựng bằng LumReels: hố đen, mười chất liệu, poster risograph, sa mạc xà cừ, game PS1, vệt sáng phơi sáng" width="100%">
  <br><sub>Hố đen giả định · Mười chất liệu · Poster risograph · Sa mạc xà cừ · Game 3D PS1 · Vệt sáng phơi sáng</sub>
</p>

---

## Làm được gì

|  |  |
|---|---|
| 🎬 **Hơn 100 mẫu phong cách** | Faceless, quảng cáo, đa phong cách: shader vũ trụ, 3D low-poly, giấy cắt, pixel 8-bit, risograph, terminal… Mỗi mẫu là một file mô tả bằng chữ (màu, font, bố cục, nhịp theo giây), không kèm video gốc. |
| ✍️ **AI viết cảnh, không ghép template** | Claude viết cảnh mới cho từng nội dung, tự xem ảnh xem thử và sửa. Nút **Viết lại kịch bản** xếp chữ của bạn vào đúng ô của mẫu. |
| 🔊 **Âm thanh trọn gói** | 6 kiểu nhạc nền, ~30 tiếng động gắn theo chuyển động, giọng đọc tiếng Việt (VieNeu) và tiếng Anh (Kokoro), đều chạy trên máy, dự phòng edge-tts; chuẩn −14 LUFS. Đổi nhạc/giọng không phải dựng lại hình. |
| 🧩 **Nhiều mẫu một lần** | Bật **Chọn nhiều mẫu**, chọn tối đa 12 mẫu, gõ nội dung một lần: mỗi mẫu ra 1 video (cả `POST /api/jobs/batch`, `--template 009,045`, MCP `templateIds`). |
| 🤖 **Cho AI agent gọi thẳng** | MCP server, CLI và REST. Claude, Codex hay agent bất kỳ: tạo video, gửi cảnh, xem thử, render, hẹn giờ, chép MP4 ra Google Drive. |
| ⏱️ **3 giây tới 10 phút** | Gõ `90` hoặc `1:30`. Video dài tự chia cảnh, mỗi khung là hàm thuần theo thời gian nên render ổn định. |
| 🇻🇳 **Tiếng Việt chuẩn** | 25 họ font có dấu tiếng Việt, tự kiểm font thiếu dấu, chữ tràn khung, chữ quá nhỏ trước khi render. |
| ✂️ **Edit video bạn tự quay** (thử nghiệm) | Thả clip nói trước máy, chọn kiểu edit: LumReels chép lời (Whisper large-v3 tiếng Việt), Claude cắt chỗ ngập ngừng, nói dở, nói lại, rồi thêm phụ đề theo từng chữ, zoom nhấn, reframe 9:16 theo mặt, nhạc của bạn tự hạ khi nói, tiếng động, chuẩn −14 LUFS. Sửa bằng lời ("bỏ 3 giây đầu", "zoom ít lại") mà không phân tích lại. Cài một lần: `node edit/setup.mjs` (Python 3.10–3.12, ~6 GB gồm model giọng). Tab trên giao diện, `node cli.mjs edit`, REST `/api/edits`, MCP `edit_video`. |

## Thư viện mẫu

<p align="center">
  <a href="https://reels.lumtek.net"><img src="docs/img/readme/mau.jpg" alt="Lưới mẫu phong cách của LumReels" width="100%"></a>
  <br><sub>Mẫu nào cũng đã dựng thử bằng chính LumReels. Bấm để xem video có tiếng trên <a href="https://reels.lumtek.net">reels.lumtek.net</a>.</sub>
</p>

## Chạy thử trong 2 phút

Cần **Node 22+**, **ffmpeg** và **Google Chrome**.

```bash
git clone https://github.com/lumtekvn/lumreels.git
cd lumreels
npm install      # tự chép three/gsap và 25 họ font tiếng Việt
npm start        # mở http://127.0.0.1:4400
```

`npm start` kiểm bản mới trên GitHub trước và hỏi có cập nhật không (`git pull`, tự `npm install` nếu thư viện đổi). Giao diện cũng hiện thông báo khi có bản mới. Bỏ qua: `LUMREELS_SKIP_UPDATE=1`; tự đồng ý: `LUMREELS_AUTO_UPDATE=1`.

Chọn mẫu → gõ nội dung → chọn thời lượng, nhạc, giọng → **Tạo video**.

<p align="center"><img src="docs/img/ui-luoi-mau.png" alt="Giao diện LumReels: lưới mẫu bên trái, nội dung, thời lượng và âm thanh bên phải" width="88%"></p>

**AI nào dựng cảnh?** LumReels tự chọn theo thứ tự:

1. `api`: có `ANTHROPIC_API_KEY` trong `.env`.
2. `claude`: máy có [Claude Code](https://claude.com/claude-code).
3. `agent`: không có cả hai thì job dừng chờ, agent bên ngoài viết cảnh qua MCP/REST rồi render.

**Giọng đọc** là tuỳ chọn: `pip install vieneu` (tiếng Việt), `pip install kokoro soundfile` (tiếng Anh), đều chạy trên máy; `pip install edge-tts` để dự phòng qua mạng. Nhạc và tiếng động không cần cài gì thêm.

## Nối với AI agent

```jsonc
// claude_desktop_config.json, .mcp.json, hay cấu hình MCP của agent bất kỳ
{
  "mcpServers": {
    "lumreels": { "command": "node", "args": ["/đường/dẫn/lumreels/mcp/server.mjs"] }
  }
}
```

Agent có các tool `list_templates`, `rewrite_script`, `create_video`, `submit_scene`, `preview_job`, `render_job`, `set_audio`… Ví dụ nhờ agent: *"Mỗi sáng 7h lấy tin mới, dựng video mẫu 009 dài 30 giây rồi để vào Drive."*

```bash
node cli.mjs make --template 009 --content nd.txt --duration 30 --at 2026-12-01T07:00
```

Hướng dẫn có hình từng bước: **[docs/HUONG-DAN-KET-NOI-AGENT.md](docs/HUONG-DAN-KET-NOI-AGENT.md)**.

## Cách hoạt động

```
nội dung + mẫu ──► PROMPT (guidance của mẫu + luật viết cảnh)
                    │
                    ▼
           AI viết scene/index.html ──► xem thử 16 khung + kiểm font ──► AI tự sửa
                    │
                    ▼
     HyperFrames (Chrome headless) render 1080×1920 30fps ──► trộn nhạc · tiếng động · giọng ──► out.mp4
```

Mỗi cảnh là một trang HTML khai báo `VideoScene.define({ duration, render(t) })`: khung hình là hàm thuần theo `t`, nên dùng được DOM, SVG, Canvas, shader WebGL và Three.js mà vẫn render đúng từng khung.

## Tài liệu

| | |
|---|---|
| [docs/CHI-TIET.md](docs/CHI-TIET.md) | Biến `.env`, luồng job, CLI/REST/MCP đầy đủ, cây thư mục, âm thanh, **thêm mẫu mới** |
| [docs/HUONG-DAN-KET-NOI-AGENT.md](docs/HUONG-DAN-KET-NOI-AGENT.md) | Nối Claude, ChatGPT/Codex, hẹn giờ, xuất Google Drive |
| [engine/AUTHORING.md](engine/AUTHORING.md) | Luật viết cảnh cho AI (hoặc cho người) |
| [templates/GUIDANCE-SPEC.md](templates/GUIDANCE-SPEC.md) | Khuôn 12 mục để mô tả một phong cách |

## Giấy phép

[MIT](LICENSE). Render bằng [HyperFrames](https://www.npmjs.com/package/hyperframes) (Apache-2.0); font OFL. Repo không kèm video tham chiếu: mẫu nào cũng chỉ là bản mô tả phong cách bằng chữ, mọi chữ trên video lấy từ nội dung của bạn. Giấy phép bên thứ ba (GSAP không phải MIT): [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<p align="center"><sub>Làm bởi Lumtek · Việt Nam</sub></p>
