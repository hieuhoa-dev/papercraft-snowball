# Ném Tuyết

Trận chiến tuyết trong một ngôi làng giấy gấp. Chơi với máy hoặc với bạn bè qua mạng, tối đa 4 đấu 4. Luật chơi, máy và máy chủ viết bằng Rust; hình vẽ dùng [papercraft](https://github.com/xikhar/papercraft).

![Trận 4 đấu 4 trong làng giấy, đang ngắm ném](docs/tran-dau.jpg)

## Cách chơi

- **WASD** hoặc phím mũi tên để chạy. **Giữ chuột** (hoặc phím cách) để lấy lực, thả ra để ném.
- Trên điện thoại: ngón trái chạy, ngón phải kéo để ngắm, thả để ném.
- Mỗi người mang tối đa 5 quả. Đứng yên để vo thêm.
- Trúng 3 quả thì ngã, 3 giây sau đứng dậy ở sân nhà.
- Tường tuyết vỡ dần. Cây, nhà và đá thì không.
- Sau 3 phút, đội hạ được nhiều hơn sẽ thắng.

## Hình ảnh

| Trang đầu | Phòng chờ trực tuyến |
| --- | --- |
| ![Trang đầu: chọn số người, độ khó, tạo hoặc vào phòng](docs/menu.jpg) | ![Phòng chờ với mã phòng và hai đội](docs/phong-cho.jpg) |

Trên điện thoại, với hai cần ảo và đồ họa nhẹ:

![Chơi trên màn hình điện thoại ngang](docs/dien-thoai.jpg)

## Chạy trên máy

Cần Rust bản ổn định (cài qua rustup).

```bash
./scripts/build-web.sh
```

```bash
cargo run --release -p snowball-server
```

Mở http://localhost:8080. Đổi cổng bằng biến `PORT`, đổi thư mục trang web bằng `WEB_DIR`.

## Đưa lên mạng

**Chỉ chơi với máy:** chạy `scripts/build-web.sh`, rồi đưa thư mục `web/` lên bất kỳ nơi nào chứa trang tĩnh.

**Có chơi trực tuyến:** cần một máy chủ luôn bật và hỗ trợ WebSocket. `Dockerfile` đóng gói cả trang web lẫn máy chủ vào một ảnh, nghe ở cổng 8080. Phòng chơi nằm trong bộ nhớ, nên chỉ chạy **một** bản, và khởi động lại là mất các phòng đang mở.

Nếu trang và máy chủ ở hai địa chỉ khác nhau, điền địa chỉ máy chủ vào thẻ `<meta name="snowball-server">` trong `web/index.html`.

## Mã nguồn

| Nơi | Việc |
| --- | --- |
| `crates/core` | Luật chơi, vật lý, máy |
| `crates/wasm` | Đưa luật chơi vào trình duyệt |
| `crates/server` | Phòng chơi trực tuyến, phục vụ trang web |
| `web/js` | Làng giấy, nhân vật, điều khiển, âm thanh, giao diện |

Trình duyệt và máy chủ chạy cùng một bộ luật. Khi chơi trực tuyến, máy chủ quyết định mọi thứ.

## Kiểm tra

```bash
cargo test --release
```

Kiểm tra trên trình duyệt cần Playwright và một máy chủ đang chạy. Thay `local` bằng `online` hoặc `phone` để kiểm tra phần khác.

```bash
node tests/browser.mjs local
```

## Ghi công

papercraft (MIT), three.js (MIT), phông Paytone One và Baloo 2 (SIL OFL). Giấy phép nằm cạnh từng thư viện trong `web/vendor`.
