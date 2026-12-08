"use client";
import { useRouter } from "next/navigation";

/**
 * Nút "quay lại" của giao diện Coach: về đúng trang vừa đứng trước đó
 * (danh sách khách, Check-in tuần, Hồ sơ...). Nếu trang được mở trực tiếp
 * (tab mới, không có lịch sử) thì về trang dự phòng.
 */
export function useGoBack(fallback: string = "/coach") {
  const router = useRouter();
  return () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(fallback);
    }
  };
}
