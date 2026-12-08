import dayjs from "dayjs";

/**
 * Đếm buổi tập theo NGÀY KHÁCH THỰC SỰ TẬP (completed_at), để khớp với tuần check-in.
 * Số buổi cần tập/tuần = số buổi mỗi tuần của Block khách đang chạy.
 */

// Câu select dùng chung: lấy toàn bộ buổi tập của khách qua programs -> blocks -> workouts
export const WORKOUT_SELECT = "id, client_id, created_at, name, blocks(id, name, order_index, workouts(name, week_number, order_index, is_completed, completed_at))";

export interface WorkoutLite {
  clientId: string;
  blockId: string;
  blockRank: number; // thứ tự block (theo phase tạo trước + order_index)
  weekNumber: number;
  date: string | null; // ngày hoàn thành (giờ địa phương), null nếu chưa tập
  // Chi tiết để Coach soi: buổi nào, thuộc Block/Tuần nào, xong lúc mấy giờ
  name: string;
  blockName: string;
  programName: string;
  completedAt: string | null;
}

export function flattenPrograms(programs: any[]): WorkoutLite[] {
  const sorted = [...(programs || [])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const out: WorkoutLite[] = [];
  sorted.forEach((p, pi) => {
    [...(p.blocks || [])].sort((a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0)).forEach((b: any, bi: number) => {
      (b.workouts || []).forEach((w: any) => {
        out.push({
          clientId: p.client_id,
          blockId: b.id,
          blockRank: pi * 1000 + bi,
          weekNumber: w.week_number ?? 1,
          date: w.is_completed && w.completed_at ? dayjs(w.completed_at).format("YYYY-MM-DD") : null,
          name: w.name || `Buổi ${(w.order_index ?? 0) + 1}`,
          blockName: b.name || `Block ${bi + 1}`,
          programName: p.name || "",
          completedAt: w.is_completed ? w.completed_at : null,
        });
      });
    });
  });
  return out;
}

/** Số buổi đã tập trong khoảng ngày [from, to] (YYYY-MM-DD) */
export function countDone(ws: WorkoutLite[], from: string, to: string): number {
  return ws.filter(w => w.date && w.date >= from && w.date <= to).length;
}

/** Các buổi đã tập theo từng ngày (xếp theo giờ hoàn thành) */
export function doneByDate(ws: WorkoutLite[]): Record<string, WorkoutLite[]> {
  const map: Record<string, WorkoutLite[]> = {};
  ws.forEach(w => { if (w.date) (map[w.date] ||= []).push(w); });
  Object.values(map).forEach(list => list.sort((a, b) => String(a.completedAt).localeCompare(String(b.completedAt))));
  return map;
}

/**
 * Số buổi cần tập mỗi tuần, tính theo Block khách đang chạy tại thời điểm `to`:
 * Block của buổi gần nhất đã tập (tính tới `to`), nếu chưa tập buổi nào thì lấy Block đầu tiên.
 */
export function plannedPerWeek(ws: WorkoutLite[], to: string): number | null {
  if (!ws.length) return null;
  const done = ws.filter(w => w.date && w.date <= to).sort((a, b) => a.date!.localeCompare(b.date!));
  const blockId = done.length ? done[done.length - 1].blockId : [...ws].sort((a, b) => a.blockRank - b.blockRank)[0].blockId;
  const perWeek: Record<number, number> = {};
  ws.filter(w => w.blockId === blockId).forEach(w => { perWeek[w.weekNumber] = (perWeek[w.weekNumber] || 0) + 1; });
  const max = Math.max(0, ...Object.values(perWeek));
  return max > 0 ? max : null;
}
