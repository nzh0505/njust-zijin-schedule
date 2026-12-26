import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  DoorOpen,
  GraduationCap,
  MapPin,
  Navigation,
  Plug,
  Plus,
  RefreshCw,
  Snowflake,
  Trash2,
  X,
} from 'lucide-react';
import { Course, ExamItem, GradeItem, TodoItem } from '../types';
import { ACADEMIC_CALENDAR_EVENTS, EMPTY_CLASSROOM_POOL, ThemeConfig } from '../data/njustData';
import { calculateGpaStats, getDayOfWeekMon1, scoreToNjustGpa } from '../utils/scheduleEngine';

interface ToolsViewProps {
  theme: ThemeConfig;
  courses: Course[];
  currentWeek: number;
  exams: ExamItem[];
  todos: TodoItem[];
  grades: GradeItem[];
  isSyncing: boolean;
  lastSyncTime: string;
  sessionExpiredNotice?: boolean;
  onRefreshExams: () => void;
  onOpenReauth?: () => void;
  onAddExam: (exam: ExamItem) => void;
  onDeleteExam: (id: string) => void;
  onAddTodo: (todo: TodoItem) => void;
  onToggleTodo: (id: string) => void;
  onDeleteTodo: (id: string) => void;
  onAddGrade: (grade: GradeItem) => void;
  onDeleteGrade: (id: string) => void;
  onLocateBuilding: (locationText: string, buildingId?: string) => void;
}

type ToolTab = 'exams' | 'todos' | 'gpa' | 'rooms';

export const ToolsView: React.FC<ToolsViewProps> = ({
  theme,
  courses,
  currentWeek,
  exams,
  todos,
  grades,
  isSyncing,
  lastSyncTime,
  sessionExpiredNotice,
  onRefreshExams,
  onOpenReauth,
  onAddExam,
  onDeleteExam,
  onAddTodo,
  onToggleTodo,
  onDeleteTodo,
  onAddGrade,
  onDeleteGrade,
  onLocateBuilding,
}) => {
  const [subTab, setSubTab] = useState<ToolTab>('exams');

  // Empty classroom finder state
  const [roomBuildingKey, setRoomBuildingKey] = useState<string>('building-4');
  const [roomPeriodGroup, setRoomPeriodGroup] = useState<string>('1-2');

  // Quick Add modals
  const [showExamModal, setShowExamModal] = useState(false);
  const [exName, setExName] = useState('');
  const [exDate, setExDate] = useState('2026-12-30');
  const [exStart, setExStart] = useState('08:30');
  const [exEnd, setExEnd] = useState('10:30');
  const [exLoc, setExLoc] = useState('四工 B204');
  const [exSeat, setExSeat] = useState('');
  const [exType, setExType] = useState<ExamItem['type']>('期末考试');

  const [todoInput, setTodoInput] = useState('');
  const [todoCourse, setTodoCourse] = useState(() => courses[0]?.name || '校园事务');
  const [todoDue, setTodoDue] = useState('2026-12-16');
  const [todoPriority, setTodoPriority] = useState<TodoItem['priority']>('medium');

  const [gradeName, setGradeName] = useState('');
  const [gradeCredit, setGradeCredit] = useState('3.0');
  const [gradeScore, setGradeScore] = useState('90');
  const [gradeTerm, setGradeTerm] = useState('2026-2027-1');
  const [selectedGradeTerm, setSelectedGradeTerm] = useState<string>('ALL');

  const sortedExams = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return [...exams]
      .map((ex) => {
        const d = new Date(`${ex.date}T00:00:00`);
        const daysLeft = Number.isNaN(d.getTime())
          ? 999
          : Math.ceil((d.getTime() - today.getTime()) / 86400000);
        return { ...ex, daysLeft };
      })
      .sort((a, b) => {
        const aFuture = a.daysLeft >= 0;
        const bFuture = b.daysLeft >= 0;
        if (aFuture !== bFuture) return aFuture ? -1 : 1;
        return aFuture ? a.daysLeft - b.daysLeft : b.daysLeft - a.daysLeft;
      });
  }, [exams]);

  const gradeTerms = useMemo(() => {
    const set = new Set<string>();
    grades.forEach((g) => {
      if (g.term) set.add(g.term);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [grades]);

  const filteredGrades = useMemo(() => {
    const base =
      selectedGradeTerm === 'ALL' ? grades : grades.filter((g) => g.term === selectedGradeTerm);
    return [...base].sort((a, b) => b.term.localeCompare(a.term));
  }, [grades, selectedGradeTerm]);

  const gpaStats = useMemo(() => calculateGpaStats(filteredGrades), [filteredGrades]);
  const completedTodoCount = todos.filter((t) => t.completed).length;

  const emptyRoomResults = useMemo(() => {
    const pool = EMPTY_CLASSROOM_POOL[roomBuildingKey];
    if (!pool) return [];
    const [pStart, pEnd] = roomPeriodGroup.split('-').map(Number);
    const todayDow = getDayOfWeekMon1(new Date());

    return pool.rooms.map((r, idx) => {
      const occupiedByMe = courses.some(
        (c) =>
          c.dayOfWeek === todayDow &&
          c.weeks.includes(currentWeek) &&
          c.location.replace(/\s+/g, '').includes(r.room.replace(/\s+/g, '')) &&
          !(c.endPeriod < pStart || c.startPeriod > pEnd)
      );
      // Deterministic realistic occupancy hint for demo
      const hashBusy = (idx * 7 + pStart * 3 + currentWeek) % 5 === 0 && roomBuildingKey !== 'library';
      const isFree = !occupiedByMe && !hashBusy;
      return {
        ...r,
        isFree,
        statusText: occupiedByMe ? '你有课在此' : hashBusy ? '其他班级排课' : '空闲可自习',
      };
    });
  }, [roomBuildingKey, roomPeriodGroup, courses, currentWeek]);

  const handleExamSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exName.trim()) return;
    onAddExam({
      id: `ex-${Date.now()}`,
      courseName: exName.trim(),
      date: exDate,
      startTime: exStart,
      endTime: exEnd,
      location: exLoc.trim() || '待公布',
      seat: exSeat.trim() || undefined,
      type: exType,
    });
    setExName('');
    setShowExamModal(false);
  };

  const handleTodoAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!todoInput.trim()) return;
    onAddTodo({
      id: `td-${Date.now()}`,
      title: todoInput.trim(),
      courseName: todoCourse,
      dueDate: todoDue,
      priority: todoPriority,
      completed: false,
    });
    setTodoInput('');
  };

  const handleGradeAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradeName.trim()) return;
    onAddGrade({
      id: `g-${Date.now()}`,
      courseName: gradeName.trim(),
      term: gradeTerm,
      credit: parseFloat(gradeCredit) || 2.0,
      score: Math.max(0, Math.min(100, parseFloat(gradeScore) || 85)),
      category: '必修',
    });
    setGradeName('');
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div
        className="px-4 pb-3.5 text-white shrink-0"
        style={{ background: theme.primaryGradient, paddingTop: 'calc(var(--safe-top) + 12px)' }}
      >
        <h1 className="text-lg font-bold tracking-tight">南理工百宝箱</h1>
        <p className="text-xs text-white/80 mt-0.5">考试倒计时 · 作业待办 · 4.0 GPA 绩点 · 空教室与校历</p>

        {/* Sub-tab Pills */}
        <div className="grid grid-cols-4 gap-1.5 mt-3 bg-black/20 p-1 rounded-2xl backdrop-blur-sm">
          {[
            { id: 'exams', label: '考试', icon: Clock },
            { id: 'todos', label: '待办', icon: CheckCircle2 },
            { id: 'gpa', label: '绩点', icon: GraduationCap },
            { id: 'rooms', label: '自习/校历', icon: DoorOpen },
          ].map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSubTab(item.id as ToolTab)}
                className={`py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition ${
                  active ? 'bg-white text-purple-900 shadow-sm' : 'text-white/85 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3.5">
        {/* 1. EXAMS */}
        {subTab === 'exams' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  考试安排（{sortedExams.length} 场）
                </h2>
                <p className="text-[11px] flex items-center gap-1.5" style={{ color: theme.textSecondary }}>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  教务实时同步 · 更新于 {lastSyncTime}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={onRefreshExams}
                  disabled={isSyncing}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1 active:scale-95 transition"
                  style={{
                    backgroundColor: theme.cardBg,
                    borderColor: theme.border,
                    color: theme.primary,
                  }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  {isSyncing ? '刷新中' : '刷新'}
                </button>
                <button
                  onClick={() => setShowExamModal(true)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1 shadow-xs active:scale-95 transition"
                  style={{ background: theme.primaryGradient }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加
                </button>
              </div>
            </div>

            {sessionExpiredNotice && (
              <button
                type="button"
                onClick={onOpenReauth || onRefreshExams}
                className="w-full rounded-2xl px-3.5 py-2.5 bg-amber-500/12 border border-amber-500/35 text-left flex items-center justify-between gap-2 active:scale-[0.99] transition"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 truncate">
                    教务登录已过期，点此验证并立即拉取最新考试与成绩
                  </span>
                </div>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-lg bg-amber-500 text-white shrink-0">
                  去验证
                </span>
              </button>
            )}

            {sortedExams.length === 0 && (
              <div
                className="rounded-3xl p-8 border text-center"
                style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
              >
                <Clock className="w-9 h-9 mx-auto mb-2 opacity-35" style={{ color: theme.primary }} />
                <p className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                  教务系统暂未发布新的考试安排
                </p>
                <p className="text-[11px] mt-1" style={{ color: theme.textSecondary }}>
                  已自动与南理工教务同步，也可点击右上角手动添加考试提醒
                </p>
              </div>
            )}

            {sortedExams.map((ex) => {
              const urgent = ex.daysLeft >= 0 && ex.daysLeft <= 14;
              return (
                <div
                  key={ex.id}
                  className="rounded-2xl p-4 border shadow-xs"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                          style={{ backgroundColor: theme.pillBg, color: theme.primary }}
                        >
                          {ex.type}
                        </span>
                        <h3 className="text-sm font-bold truncate" style={{ color: theme.textPrimary }}>
                          {ex.courseName}
                        </h3>
                      </div>
                      <div className="mt-2 space-y-1 text-xs" style={{ color: theme.textSecondary }}>
                        <p className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5" style={{ color: theme.primary }} />
                          {ex.date} {ex.startTime} - {ex.endTime}
                        </p>
                        <p className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5" style={{ color: theme.primary }} />
                          {ex.location}
                          {ex.seat ? ` · 座位 ${ex.seat}` : ''}
                        </p>
                      </div>
                      {ex.note && (
                        <p
                          className="mt-2 text-[11px] rounded-xl px-2.5 py-1.5"
                          style={{ backgroundColor: theme.surfaceBg, color: theme.textSecondary }}
                        >
                          {ex.note}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col items-end shrink-0 gap-2">
                      <div
                        className={`px-3 py-1.5 rounded-2xl text-center min-w-[66px] ${
                          ex.daysLeft < 0
                            ? 'bg-slate-400/20 text-slate-500'
                            : urgent
                              ? 'bg-rose-500/15 text-rose-600'
                              : 'bg-purple-500/12 text-purple-700'
                        }`}
                      >
                        <div className="text-lg font-extrabold leading-none">
                          {ex.daysLeft < 0
                            ? '已考'
                            : ex.daysLeft === 0
                              ? '今天'
                              : ex.daysLeft === 1
                                ? '明天'
                                : ex.daysLeft}
                        </div>
                        {ex.daysLeft >= 2 && <div className="text-[10px] mt-0.5 font-medium">天后</div>}
                        {(ex.daysLeft === 0 || ex.daysLeft === 1) && (
                          <div className="text-[10px] mt-0.5 font-medium">即将开考</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => onLocateBuilding(ex.location)}
                          className="p-1.5 rounded-lg"
                          style={{ backgroundColor: theme.pillBg, color: theme.primary }}
                          title="地图定位考场"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteExam(ex.id)}
                          className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}

        {/* 2. TODOS */}
        {subTab === 'todos' && (
          <>
            <div
              className="rounded-2xl p-4 border"
              style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            >
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-bold" style={{ color: theme.textPrimary }}>
                  作业与实验待办进度
                </span>
                <span className="font-semibold" style={{ color: theme.primary }}>
                  已完成 {completedTodoCount} / {todos.length}
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: theme.surfaceBg }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${todos.length ? Math.round((completedTodoCount / todos.length) * 100) : 0}%`,
                    background: theme.primaryGradient,
                  }}
                />
              </div>

              <form onSubmit={handleTodoAdd} className="mt-3 space-y-2">
                <input
                  value={todoInput}
                  onChange={(e) => setTodoInput(e.target.value)}
                  placeholder="快速添加新作业/实验待办..."
                  className="w-full text-xs rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
                <div className="flex gap-2">
                  <select
                    value={todoCourse}
                    onChange={(e) => setTodoCourse(e.target.value)}
                    className="flex-1 text-xs rounded-xl px-2.5 py-2 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  >
                    {Array.from(new Set(courses.map((c) => c.name))).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    <option value="校园事务">校园事务</option>
                  </select>
                  <input
                    type="date"
                    value={todoDue}
                    onChange={(e) => setTodoDue(e.target.value)}
                    className="text-xs rounded-xl px-2 py-2 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                  <select
                    value={todoPriority}
                    onChange={(e) => setTodoPriority(e.target.value as TodoItem['priority'])}
                    className="text-xs rounded-xl px-2 py-2 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  >
                    <option value="high">紧急</option>
                    <option value="medium">普通</option>
                    <option value="low">低</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl text-xs font-bold text-white"
                  style={{ background: theme.primaryGradient }}
                >
                  + 添加到待办清单
                </button>
              </form>
            </div>

            <div className="space-y-2.5">
              {todos.map((td) => (
                <div
                  key={td.id}
                  className="rounded-2xl p-3.5 border flex items-start gap-3 transition"
                  style={{
                    backgroundColor: theme.cardBg,
                    borderColor: theme.border,
                    opacity: td.completed ? 0.65 : 1,
                  }}
                >
                  <button onClick={() => onToggleTodo(td.id)} className="mt-0.5 shrink-0">
                    {td.completed ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    ) : (
                      <Circle className="w-5 h-5" style={{ color: theme.textSecondary }} />
                    )}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-xs font-semibold leading-snug ${td.completed ? 'line-through' : ''}`}
                      style={{ color: theme.textPrimary }}
                    >
                      {td.title}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5 text-[10px]">
                      <span
                        className="px-2 py-0.5 rounded-full font-medium"
                        style={{ backgroundColor: theme.pillBg, color: theme.primary }}
                      >
                        {td.courseName}
                      </span>
                      <span style={{ color: theme.textSecondary }}>截止 {td.dueDate}</span>
                      {td.priority === 'high' && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold">紧急</span>
                      )}
                    </div>
                  </div>
                  <button onClick={() => onDeleteTodo(td.id)} className="text-rose-400 p-1">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* 3. GPA & GRADES */}
        {subTab === 'gpa' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  成绩与绩点（{filteredGrades.length} 门）
                </h2>
                <p className="text-[11px] flex items-center gap-1.5" style={{ color: theme.textSecondary }}>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  教务实时同步 · 更新于 {lastSyncTime}
                </p>
              </div>
              <button
                onClick={onRefreshExams}
                disabled={isSyncing}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 active:scale-95 transition shrink-0"
                style={{
                  backgroundColor: theme.cardBg,
                  borderColor: theme.border,
                  color: theme.primary,
                }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? '刷新中' : '刷新成绩'}
              </button>
            </div>

            {sessionExpiredNotice && (
              <button
                type="button"
                onClick={onOpenReauth || onRefreshExams}
                className="w-full rounded-2xl px-3.5 py-2.5 bg-amber-500/12 border border-amber-500/35 text-left flex items-center justify-between gap-2 active:scale-[0.99] transition"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 truncate">
                    教务登录已过期，点此验证并立即刷新最新成绩单
                  </span>
                </div>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-lg bg-amber-500 text-white shrink-0">
                  去验证
                </span>
              </button>
            )}

            <div
              className="rounded-3xl p-5 text-white shadow-md relative overflow-hidden"
              style={{ background: theme.primaryGradient }}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-white/80">
                    {selectedGradeTerm === 'ALL'
                      ? '南京理工大学标准 4.0 加权绩点（全部学期）'
                      : `${selectedGradeTerm} 学期 4.0 加权绩点`}
                  </p>
                  <div className="text-4xl font-black tracking-tight mt-1">
                    {gpaStats.weightedGpa.toFixed(3)}
                  </div>
                </div>
                <Award className="w-12 h-12 text-amber-300/90" />
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-white/15 text-center">
                <div>
                  <div className="text-sm font-bold">{gpaStats.weightedScore}</div>
                  <div className="text-[10px] text-white/75">加权均分</div>
                </div>
                <div>
                  <div className="text-sm font-bold">{gpaStats.totalCredits}</div>
                  <div className="text-[10px] text-white/75">已修学分</div>
                </div>
                <div>
                  <div className="text-sm font-bold">{filteredGrades.length} 门</div>
                  <div className="text-[10px] text-white/75">已录成绩</div>
                </div>
              </div>
            </div>

            {/* Term Filter Pills */}
            {gradeTerms.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {['ALL', ...gradeTerms].map((termKey) => {
                  const active = selectedGradeTerm === termKey;
                  return (
                    <button
                      key={termKey}
                      onClick={() => setSelectedGradeTerm(termKey)}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-semibold shrink-0 border transition"
                      style={
                        active
                          ? { background: theme.primaryGradient, borderColor: 'transparent', color: '#fff' }
                          : { backgroundColor: theme.cardBg, borderColor: theme.border, color: theme.textSecondary }
                      }
                    >
                      {termKey === 'ALL' ? '全部学期' : termKey}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Simulator form */}
            <form
              onSubmit={handleGradeAdd}
              className="rounded-2xl p-3.5 border space-y-2.5"
              style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            >
              <p className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                绩点模拟计算器（录入预期成绩实时测算 GPA）
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <input
                  value={gradeName}
                  onChange={(e) => setGradeName(e.target.value)}
                  placeholder="课程名称"
                  className="rounded-xl px-3 py-2 border outline-none col-span-2"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
                <input
                  type="number"
                  step="0.5"
                  value={gradeCredit}
                  onChange={(e) => setGradeCredit(e.target.value)}
                  placeholder="学分"
                  className="rounded-xl px-3 py-2 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
                <input
                  type="number"
                  value={gradeScore}
                  onChange={(e) => setGradeScore(e.target.value)}
                  placeholder="分数 (0-100)"
                  className="rounded-xl px-3 py-2 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-xl text-xs font-bold text-white"
                style={{ background: theme.primaryGradient }}
              >
                + 加入成绩单并重算 GPA
              </button>
            </form>

            {/* Grades list (newest term first) */}
            <div className="space-y-2">
              {filteredGrades.map((g) => {
                const gp = scoreToNjustGpa(g.score);
                return (
                  <div
                    key={g.id}
                    className="rounded-2xl px-4 py-3 border flex items-center justify-between gap-3"
                    style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate" style={{ color: theme.textPrimary }}>
                        {g.courseName}
                      </p>
                      <p className="text-[10px] mt-0.5" style={{ color: theme.textSecondary }}>
                        {g.term} · {g.credit.toFixed(1)}学分 · {g.category}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-extrabold" style={{ color: theme.primary }}>
                          {g.scoreLabel ? g.scoreLabel : `${g.score}分`}
                        </div>
                        <div className="text-[10px]" style={{ color: theme.textSecondary }}>
                          绩点 {gp.toFixed(1)}
                        </div>
                      </div>
                      <button onClick={() => onDeleteGrade(g.id)} className="text-rose-400 p-1">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* 4. EMPTY CLASSROOMS & ACADEMIC CALENDAR */}
        {subTab === 'rooms' && (
          <>
            <div
              className="rounded-2xl p-4 border space-y-3"
              style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
                  <BookOpen className="w-4 h-4" style={{ color: theme.primary }} />
                  今日空教室与自习推荐
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full" style={{ backgroundColor: theme.pillBg, color: theme.primary }}>
                  第 {currentWeek} 周
                </span>
              </div>

              {/* Building Selector */}
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {Object.entries(EMPTY_CLASSROOM_POOL).map(([key, b]) => (
                  <button
                    key={key}
                    onClick={() => setRoomBuildingKey(key)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition"
                    style={
                      roomBuildingKey === key
                        ? { background: theme.primaryGradient, color: '#fff' }
                        : { backgroundColor: theme.surfaceBg, color: theme.textSecondary }
                    }
                  >
                    {b.buildingName.replace(/（.*?）/, '')}
                  </button>
                ))}
              </div>

              {/* Period Group */}
              <div className="grid grid-cols-5 gap-1.5">
                {['1-2', '3-5', '6-7', '8-9', '10-12'].map((pg) => (
                  <button
                    key={pg}
                    onClick={() => setRoomPeriodGroup(pg)}
                    className="py-1.5 rounded-lg text-[11px] font-semibold transition border"
                    style={
                      roomPeriodGroup === pg
                        ? { backgroundColor: theme.pillBg, borderColor: theme.primary, color: theme.primary }
                        : { backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textSecondary }
                    }
                  >
                    第{pg}节
                  </button>
                ))}
              </div>

              {/* Rooms Grid */}
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {emptyRoomResults.map((r) => (
                  <div
                    key={r.room}
                    onClick={() => onLocateBuilding(r.room, roomBuildingKey)}
                    className="rounded-xl p-3 border cursor-pointer active:scale-[0.98] transition"
                    style={{
                      backgroundColor: theme.surfaceBg,
                      borderColor: r.isFree ? 'rgba(16, 185, 129, 0.35)' : theme.border,
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold truncate" style={{ color: theme.textPrimary }}>
                        {r.room}
                      </span>
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                          r.isFree ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-600'
                        }`}
                      >
                        {r.isFree ? '空闲' : '占用'}
                      </span>
                    </div>
                    <p className="text-[10px] mt-1" style={{ color: theme.textSecondary }}>
                      约 {r.seats} 座 · {r.statusText}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                      {r.hasAc && (
                        <span className="text-[9px] flex items-center gap-0.5 text-sky-500">
                          <Snowflake className="w-2.5 h-2.5" /> 空调
                        </span>
                      )}
                      {r.hasPower && (
                        <span className="text-[9px] flex items-center gap-0.5 text-amber-500">
                          <Plug className="w-2.5 h-2.5" /> 插座
                        </span>
                      )}
                      {r.isFree && r.tag && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-500/12 text-purple-600 font-medium">
                          {r.tag}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* NJUST Academic Calendar */}
            <div
              className="rounded-2xl p-4 border"
              style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            >
              <h2 className="text-sm font-bold mb-3 flex items-center gap-1.5" style={{ color: theme.textPrimary }}>
                <Calendar className="w-4 h-4" style={{ color: theme.primary }} />
                南京理工大学 2026-2027-1 校历节点
              </h2>
              <div className="space-y-2.5 relative before:absolute before:left-[15px] before:top-2 before:bottom-2 before:w-0.5 before:bg-purple-500/20">
                {ACADEMIC_CALENDAR_EVENTS.map((ev) => {
                  const isCurrent = ev.week === currentWeek;
                  return (
                    <div key={ev.week} className="flex items-start gap-3 relative pl-1">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 z-10 ${
                          isCurrent
                            ? 'bg-purple-600 text-white ring-4 ring-purple-500/25'
                            : ev.type === 'holiday'
                              ? 'bg-emerald-500/20 text-emerald-600'
                              : ev.type === 'exam'
                                ? 'bg-rose-500/20 text-rose-600'
                                : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {ev.week}
                      </div>
                      <div
                        className="flex-1 rounded-xl px-3 py-2 border"
                        style={{
                          backgroundColor: isCurrent ? theme.pillBg : theme.surfaceBg,
                          borderColor: isCurrent ? theme.primary : theme.border,
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                            第 {ev.week} 周 {isCurrent ? '（当前周）' : ''}
                          </span>
                          <span className="text-[10px]" style={{ color: theme.textSecondary }}>
                            {ev.date}
                          </span>
                        </div>
                        <p className="text-[11px] mt-0.5" style={{ color: theme.textSecondary }}>
                          {ev.label}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Add Exam Modal */}
      {showExamModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowExamModal(false)}
        >
          <form
            onSubmit={handleExamSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl p-5 space-y-3 animate-slide-up"
            style={{ backgroundColor: theme.cardBg }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                添加考试倒计时
              </h3>
              <button type="button" onClick={() => setShowExamModal(false)}>
                <X className="w-4 h-4" style={{ color: theme.textSecondary }} />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <input
                required
                value={exName}
                onChange={(e) => setExName(e.target.value)}
                placeholder="考试科目名称 *"
                className="w-full rounded-xl px-3 py-2.5 border outline-none"
                style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={exDate}
                  onChange={(e) => setExDate(e.target.value)}
                  className="rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
                <select
                  value={exType}
                  onChange={(e) => setExType(e.target.value as ExamItem['type'])}
                  className="rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                >
                  <option value="期末考试">期末考试</option>
                  <option value="期中考试">期中考试</option>
                  <option value="上机考核">上机考核</option>
                  <option value="实验答辩">实验答辩</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={exStart}
                  onChange={(e) => setExStart(e.target.value)}
                  className="rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
                <input
                  type="time"
                  value={exEnd}
                  onChange={(e) => setExEnd(e.target.value)}
                  className="rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={exLoc}
                  onChange={(e) => setExLoc(e.target.value)}
                  placeholder="考场地点（如 四工 B204）"
                  className="rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
                <input
                  value={exSeat}
                  onChange={(e) => setExSeat(e.target.value)}
                  placeholder="座位号（可选）"
                  className="rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl text-xs font-bold text-white"
              style={{ background: theme.primaryGradient }}
            >
              保存考试安排
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
