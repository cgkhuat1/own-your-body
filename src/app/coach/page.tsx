"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { Users, Search, BookOpen, Settings, LogOut, ArrowRight, Loader2, Dumbbell, Plus, Activity, X, TrendingUp, Ruler, PhoneCall } from "lucide-react";
import Link from "next/link";
import { checkNeedsMeasurement } from "@/lib/measurements";
import { useScrollRestore } from "@/lib/useScrollRestore";

export default function CoachDashboard() {
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUserRole, setCurrentUserRole] = useState<string>('coach');
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState(() => {
    if (typeof window === "undefined") return "";
    try { return sessionStorage.getItem("coach:clientSearch") || ""; } catch { return ""; }
  });
  useEffect(() => {
    try { sessionStorage.setItem("coach:clientSearch", searchQuery); } catch {}
  }, [searchQuery]);
  useScrollRestore("coach-clients", !loading);

  // Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [newClient, setNewClient] = useState({ full_name: '', email: '', password: '' });
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');

  useEffect(() => {
    checkSessionAndFetch();
  }, []);

  const checkSessionAndFetch = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      window.location.href = "/login";
      return;
    }
    
    setCurrentUserId(session.user.id);
    
    // Check role
    const { data: me } = await supabase.from('users').select('role').eq('id', session.user.id).single();
    if (me) setCurrentUserRole(me.role?.toLowerCase() || 'client');

    // Fetch clients only (exclude coaches and founders from the client list)
    let query = supabase.from('users')
      .select('id, full_name, email, role, assigned_coach_id, is_active')
      .neq('id', session.user.id)
      .eq('role', 'client'); // Only fetch clients
    
    if (me?.role?.toLowerCase() === 'coach' || me?.role?.toLowerCase() === 'pt') {
      query = query.eq('assigned_coach_id', session.user.id);
    }

    const { data: usersData } = await query;
    
    if (usersData) {
      // For each user, fetch their latest program and profile to get stats
      const clientStats = await Promise.all(usersData.map(async (u) => {
        const [{ data: programs }, { data: profile }] = await Promise.all([
          supabase.from('programs')
            .select('id, name, blocks( workouts(id, is_completed) )')
            .eq('client_id', u.id)
            .order('created_at', { ascending: false }),
          supabase.from('client_profiles')
            .select('*')
            .eq('id', u.id)
            .single()
        ]);

        const totalPrograms = programs ? programs.length : 0;
        const latestProgram = programs && programs.length > 0 ? programs[0] : null;

        let completedWorkouts = 0;
        let totalWorkouts = 0;
        let compliance = 0;
        let status = "good";
        let badgeText = "Chưa có giáo án";

        if (latestProgram) {
          latestProgram.blocks?.forEach((block: any) => {
            block.workouts?.forEach((workout: any) => {
              totalWorkouts++;
              if (workout.is_completed) completedWorkouts++;
            });
          });
          compliance = totalWorkouts === 0 ? 0 : Math.round((completedWorkouts / totalWorkouts) * 100);
          status = compliance >= 80 ? "excellent" : compliance < 30 ? "warning" : "good";
          badgeText = compliance >= 80 ? "Phong độ cao" : compliance < 30 ? "Cần nhắc nhở" : "Ổn định";
        }

        const measurementCheck = checkNeedsMeasurement(
          profile?.measurements,
          profile?.coaching_start_date,
          profile?.coaching_duration_weeks || 12
        );

        return {
          id: u.id,
          name: u.full_name || "Học viên",
          email: u.email,
          isActive: u.is_active,
          totalPrograms,
          latestProgramName: latestProgram ? latestProgram.name : "Chưa có giáo án",
          weekStats: latestProgram ? `${completedWorkouts}/${totalWorkouts}` : "0/0",
          status,
          badgeText,
          profile,
          needsMeasurement: measurementCheck.needsMeasurement,
          measurementTargetWeek: measurementCheck.targetWeek
        };
      }));

      setClients(clientStats);
    }
    setLoading(false);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = "/login";
  };

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    setAddError('');

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newClient,
          role: 'client',
          assigned_coach_id: currentUserId // Assign to current coach/founder
        })
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Có lỗi xảy ra');
      
      setShowAddModal(false);
      setNewClient({ full_name: '', email: '', password: '' });
      checkSessionAndFetch(); // Refresh list
    } catch (err: any) {
      setAddError(err.message);
    } finally {
      setAdding(false);
    }
  };

  // Lọc và sắp xếp: Đang hoạt động lên trước, Đóng băng xuống dưới
  const filteredClients = clients
    .filter(c => c.name.toLowerCase().includes(searchQuery.toLowerCase()) || c.email.toLowerCase().includes(searchQuery.toLowerCase()))
    .sort((a, b) => {
      if (a.isActive === b.isActive) return 0;
      return a.isActive ? -1 : 1;
    });

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-brand-paper"><Loader2 className="animate-spin mr-2 text-brand-moss" size={24}/> <span className="font-bold text-brand-moss">Đang tải dữ liệu HLV...</span></div>;
  }

  return (
    <>
      {/* Main Content */}
      <main className="flex-1 p-6 md:p-10 max-w-6xl mx-auto w-full">
        <header className="flex flex-col md:flex-row justify-between md:items-center mb-8 gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-brand-moss">Quản lý Khách hàng</h1>
            <p className="text-sm text-brand-moss/60 mt-1">Theo dõi tiến độ và thông tin học viên</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/coach/checkin"
              className="flex items-center gap-2 bg-white text-brand-moss border border-brand-line px-4 py-2.5 rounded-xl font-bold hover:bg-brand-sand/30 shadow-sm transition-colors"
            >
              <PhoneCall className="w-5 h-5" /> Check-in tuần
            </Link>
            <button 
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-2 bg-brand-moss text-white px-4 py-2.5 rounded-xl font-bold hover:bg-brand-mossDeep shadow-md transition-colors"
            >
              <Plus className="w-5 h-5" /> Thêm Học Viên
            </button>
          </div>
        </header>

        {/* Tìm kiếm */}
        <div className="bg-white p-2 rounded-2xl shadow-sm border border-brand-line flex items-center mb-8">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-brand-moss/40" size={20} />
            <input 
              type="text" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm theo tên hoặc email học viên..." 
              className="w-full pl-12 pr-4 py-3 bg-transparent border-none focus:outline-none focus:ring-0 text-brand-moss font-medium placeholder:font-normal"
            />
          </div>
        </div>

        {/* Danh sách Khách hàng */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredClients.length === 0 ? (
            <div className="col-span-full bg-white p-8 rounded-2xl border border-brand-line border-dashed text-center text-brand-moss/60">
              Không tìm thấy học viên nào.
            </div>
          ) : filteredClients.map(client => (
            <div key={client.id} className={`bg-white p-6 rounded-2xl shadow-sm border border-brand-line hover:shadow-lg transition-all duration-300 ${!client.isActive ? 'opacity-70 grayscale hover:grayscale-0' : 'hover:-translate-y-1'}`}>
              
              <div className="flex justify-between items-start mb-4">
                <div className="w-14 h-14 bg-brand-paper text-brand-moss rounded-full flex items-center justify-center font-black text-2xl border border-brand-line/50 uppercase">
                  {client.name ? String(client.name).split(" ").pop()?.charAt(0) : "H"}
                </div>
                
                {/* Badge Trạng Thái & Cảnh báo số đo */}
                {!client.isActive ? (
                  <div className="px-3 py-1.5 rounded-lg text-[11px] font-bold border shadow-sm bg-gray-100 text-gray-500 border-gray-200">
                    Đã ngưng tập
                  </div>
                ) : client.needsMeasurement ? (
                  <Link
                    href={`/coach/clients/${client.id}/metrics?tab=measurements&week=${client.measurementTargetWeek}`}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border shadow-sm bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100 flex items-center gap-1 transition-all"
                    title="Bấm để cập nhật số đo ngay"
                  >
                    ⚠️ Cần cập nhật số đo tuần {client.measurementTargetWeek}
                  </Link>
                ) : (
                  <div className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border shadow-sm ${
                    client.status === 'excellent' ? 'bg-amber-50 text-amber-700 border-amber-200' : 
                    client.status === 'warning' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                    {client.badgeText}
                  </div>
                )}
              </div>
              
              <h3 className="text-xl font-bold text-brand-moss">{client.name}</h3>
              <p className="text-sm font-medium text-brand-moss/60 mt-1 mb-4 flex items-center gap-1.5">
                <BookOpen size={14} /> Có {client.totalPrograms} Giáo án (Phases)
              </p>
              
              {/* Box Thống kê chi tiết Phase gần nhất */}
              <div className="bg-brand-paper rounded-xl p-3 mb-5 border border-brand-line/50">
                <p className="text-[10px] font-bold text-brand-moss/40 uppercase tracking-wider mb-1 truncate">
                  Đang tập: {client.latestProgramName}
                </p>
                <div className="flex items-center gap-4 mt-2">
                  <div className="flex-1">
                    <p className="font-bold text-brand-moss text-lg">{client.weekStats} <span className="text-xs font-normal opacity-70">buổi</span></p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 mt-4 pt-4 border-t border-brand-line/50">
                
                <Link
                  href={`/coach/clients/${client.id}/metrics`}
                  className="text-center py-2 px-1 text-[11px] font-bold text-brand-sage bg-brand-paper hover:bg-brand-sand/30 border border-brand-line rounded-lg transition-colors flex flex-col items-center justify-center gap-1 leading-tight"
                  title="Xem Cân nặng & Số đo"
                >
                  <TrendingUp size={15} /> Chỉ số
                </Link>
                <Link 
                  href={`/coach/clients/${client.id}`}
                  className="text-center py-2 text-xs font-bold text-brand-sage bg-brand-paper hover:bg-brand-sand/30 border border-brand-line rounded-lg transition-colors flex flex-col items-center justify-center gap-1"
                >
                  <Users size={16} /> Hồ Sơ
                </Link>
                <Link 
                  href={`/coach/progress?clientId=${client.id}`}
                  className={`text-center py-2 text-xs font-bold rounded-lg transition-colors flex flex-col items-center justify-center gap-1 border ${!client.isActive ? 'bg-gray-100 text-gray-400 border-gray-200 pointer-events-none' : 'text-brand-sage bg-brand-paper hover:bg-brand-sand/30 border-brand-line'}`}
                >
                  <Activity size={16} /> Tiến độ
                </Link>
                <Link 
                  href={`/coach/program?clientId=${client.id}`}
                  className={`text-center py-2 text-xs font-bold rounded-lg transition-colors shadow-md flex flex-col items-center justify-center gap-1 ${!client.isActive ? 'bg-gray-300 text-gray-500 pointer-events-none' : 'text-white bg-brand-moss hover:bg-brand-mossDeep'}`}
                >
                  <Dumbbell size={16} /> Giáo án
                </Link>
              </div>
            </div>
          ))}
        </div>
      </main>

      
      {/* Add Client Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md">
            <h2 className="text-xl font-bold text-brand-moss mb-4">Tạo tài khoản Học viên</h2>
            <form onSubmit={handleAddClient} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-brand-moss mb-1">Họ tên</label>
                <input 
                  required
                  type="text" 
                  value={newClient.full_name}
                  onChange={e => setNewClient({...newClient, full_name: e.target.value})}
                  className="w-full rounded-xl p-3 bg-brand-paper border border-brand-line focus:border-brand-moss focus:ring-1 focus:ring-brand-moss outline-none"
                  placeholder="VD: Nguyễn Tuấn Anh"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-brand-moss mb-1">Email</label>
                <input 
                  required
                  type="email" 
                  value={newClient.email}
                  onChange={e => setNewClient({...newClient, email: e.target.value})}
                  className="w-full rounded-xl p-3 bg-brand-paper border border-brand-line focus:border-brand-moss focus:ring-1 focus:ring-brand-moss outline-none"
                  placeholder="tuananh@example.com"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-brand-moss mb-1">Mật khẩu cấp sẵn</label>
                <input 
                  required
                  type="text" 
                  value={newClient.password}
                  onChange={e => setNewClient({...newClient, password: e.target.value})}
                  className="w-full rounded-xl p-3 bg-brand-paper border border-brand-line focus:border-brand-moss focus:ring-1 focus:ring-brand-moss outline-none"
                  placeholder="Nên đặt dễ nhớ, vd: ck123456"
                />
              </div>
              
              {addError && <p className="text-red-500 text-sm">{addError}</p>}
              
              <div className="flex gap-3 pt-4">
                <button type="button" onClick={() => setShowAddModal(false)} className="flex-1 py-3 text-brand-moss font-bold bg-brand-paper hover:bg-brand-line rounded-xl transition-colors">
                  Hủy
                </button>
                <button type="submit" disabled={adding} className="flex-1 py-3 text-white font-bold bg-brand-moss hover:bg-brand-mossDeep rounded-xl flex justify-center shadow-md">
                  {adding ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Tạo Tài Khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
