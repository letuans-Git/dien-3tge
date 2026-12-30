# Thiết kế điện dân dụng (3TGE) - Giai đoạn 1: Hướng dẫn cài đặt

## A. Đưa phần mềm lên Vercel
1. Vào https://vercel.com , đăng nhập bằng GitHub. Add New > Project > Import kho dien-3tge > Deploy.

## B. Tạo kho dùng chung (làm 1 lần)
1. Trong dự án trên Vercel, mở thẻ Storage > Create Database (hoặc Create Store) > Blob.
2. Chọn quyền truy cập Public. (Bắt buộc, chọn Private thì phần mềm không chạy.)
3. Bấm Connect Project, chọn dự án dien-3tge, đủ cả 3 môi trường.

## C. Lấy khóa
- Gemini: https://aistudio.google.com > Get API key > Create API key.
- Hugging Face: https://huggingface.co/settings/tokens > Create new token > loại Read.

## D. Đặt khóa trên Vercel (một lần, mọi máy dùng chung)
1. Dự án > Settings > Environment Variables.
2. Thêm GEMINI_API_KEY = khóa Gemini.
3. Thêm HF_TOKEN = mã Hugging Face.
4. (Không bắt buộc) Thêm APP_CODE = một mã bí mật, nếu sau này muốn chỉ người biết mã mới dùng được.
5. Vào thẻ Deployments > bấm ba chấm ở bản mới nhất > Redeploy.

## E. Dùng trên mọi thiết bị
- Mở địa chỉ Vercel bằng Chrome, Edge, Firefox, Safari, Cốc Cốc (bản mới).
- iPhone / iPad: Safari > Chia sẻ > Thêm vào Màn hình chính.
- Android: Chrome > ba chấm > Thêm vào màn hình chính.

## Lưu ý
- Không đăng nhập: ai có địa chỉ trang đều xem, thêm, sửa, xóa được và dùng lượt API của anh. Không chia sẻ địa chỉ rộng rãi.
- Thiết bị đã xóa nằm trong Thùng rác, khôi phục được.
- Gói Hobby miễn phí của Vercel chỉ dành cho mục đích phi thương mại.
- Thông số do AI đưa ra có thể sai. Đối chiếu nhãn rồi mới bấm "Đã đối chiếu nhãn".
