-- OYB - Bảng Check-in tuần: đánh giá chuyên môn của Coach + check-in của KOL
-- CHỈ TẠO BẢNG MỚI, không sửa hay xóa gì của bản đang chạy. Chạy lại nhiều lần không lỗi.
-- Chạy trong Supabase SQL Editor của project OYB (KHÔNG phải project CK Coaching).

create table if not exists public.weekly_checkins (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,               -- Thứ 2 đầu tuần được đánh giá
  praise text,                            -- 👏 Khen: điều khách làm tốt
  improve text,                           -- 🎯 Tuần tới cần cải thiện
  kol_note text,                          -- 🔒 Ghi chú riêng cho KOL (khách không thấy)
  checked_in boolean not null default false,
  checked_in_at timestamptz,
  client_feedback text,                   -- ☎️ Khách phản hồi gì khi check-in
  updated_at timestamptz not null default now(),
  unique (client_id, week_start)
);

-- Khóa bảo mật: chỉ tài khoản Coach / Founder / Admin / PT đọc & ghi được.
-- Học viên đăng nhập app KHÔNG đọc được bảng này (kể cả ghi chú riêng cho KOL).
alter table public.weekly_checkins enable row level security;

drop policy if exists "weekly_checkins_staff" on public.weekly_checkins;
create policy "weekly_checkins_staff" on public.weekly_checkins
  for all
  using (exists (select 1 from public.users u where u.id = auth.uid() and lower(trim(u.role)) in ('pt','coach','founder','admin')))
  with check (exists (select 1 from public.users u where u.id = auth.uid() and lower(trim(u.role)) in ('pt','coach','founder','admin')));
