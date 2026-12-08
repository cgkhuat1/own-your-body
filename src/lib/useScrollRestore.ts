"use client";
import { useEffect } from "react";

/**
 * Nhớ vị trí cuộn của một trang trong giao diện Coach, để khi bấm vào 1 khách
 * rồi quay lại thì trang vẫn đứng đúng chỗ cũ (VD: khách thứ 10) thay vì nhảy về đầu.
 * `ready` = true khi dữ liệu đã tải xong (lúc đó trang mới đủ dài để cuộn tới).
 *
 * Lưu ý OYB: giao diện Coach cuộn cả cửa sổ (window), khác CK (cuộn trong khung riêng).
 */
export function useScrollRestore(key: string, ready: boolean) {
  const storageKey = `scroll:${key}`;

  // Lưu vị trí khi Coach cuộn
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        try { sessionStorage.setItem(storageKey, String(window.scrollY)); } catch {}
      }, 120);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(t);
    };
  }, [storageKey]);

  // Trả lại vị trí cũ khi dữ liệu đã hiện ra
  useEffect(() => {
    if (!ready) return;
    let y = 0;
    try { y = Number(sessionStorage.getItem(storageKey)) || 0; } catch {}
    if (y <= 0) return;
    // Chờ trang vẽ xong (và Next.js xử lý xong cuộn của nó) rồi mới cuộn về chỗ cũ
    const t = setTimeout(() => requestAnimationFrame(() => window.scrollTo(0, y)), 60);
    return () => clearTimeout(t);
  }, [ready, storageKey]);
}
