import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { AppSettings, Course, PeriodTime, StudentProfile } from '../types';
import { COURSE_PALETTES_DARK, COURSE_PALETTES_LIGHT, ThemeConfig } from '../data/njustData';
import { matchLandmarkByLocation } from '../data/campusMapData';
import {
  buildPeriodLayout,
  computeLiveClassStatus,
  computeLiveTimeLinePosition,
  formatWeeksSummary,
  getDayOfWeekMon1,
  getWeekDates,
  parseTimeToMinutes,
  parseWeekString,
} from '../utils/scheduleEngine';

interface ScheduleViewProps {
  courses: Course[];
  periods: PeriodTime[];
  profile: StudentProfile;
  settings: AppSettings;
  theme: ThemeConfig;
  currentRealWeek: number;
  selectedWeek: number;
  setSelectedWeek: (w: number) => void;
  now: Date;
  isSyncing: boolean;
  lastSyncTime: string;
  autoSyncEnabled: boolean;
  recentChangeBanner?: string | null;
  onDismissBanner: () => void;
  onQuickSync: () => void;
  onSaveCourse: (course: Course) => void;
  onDeleteCourse: (id: string) => void;
  onLocateBuilding: (locationText: string, buildingId?: string) => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  courses,
  periods,
  profile,
  settings,
  theme,
  currentRealWeek,
  selectedWeek,
  setSelectedWeek,
  now,
  isSyncing,
  lastSyncTime,
  autoSyncEnabled,
  recentChangeBanner,
  onDismissBanner,
  onQuickSync,
  onSaveCourse,
  onDeleteCourse,
  onLocateBuilding,
}) => {
  const [showWeekDrawer, setShowWeekDrawer] = useState(false);
  const [activeCourse, setActiveCourse] = useState<Course | null>(null);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [inlineNote, setInlineNote] = useState('');

  // Form state for add/edit course
  const [formName, setFormName] = useState('');
  const [formTeacher, setFormTeacher] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formDay, setFormDay] = useState(1);
  const [formStart, setFormStart] = useState(1);
  const [formEnd, setFormEnd] = useState(2);
  const [formWeeks, setFormWeeks] = useState('1-16');
  const [formCredit, setFormCredit] = useState('2.0');
  const [formColor, setFormColor] = useState(0);
  const [formNote, setFormNote] = useState('');

  const palettes = theme.isDark ? COURSE_PALETTES_DARK : COURSE_PALETTES_LIGHT;
  const visibleDays = settings.showWeekend ? 7 : 5;
  const weekDates = useMemo(
    () => getWeekDates(profile.termStartDate, selectedWeek),
    [profile.termStartDate, selectedWeek]
  );
  const todayDow = getDayOfWeekMon1(now);
  const liveStatus = useMemo(
    () => computeLiveClassStatus(courses, periods, currentRealWeek, now),
    [courses, periods, currentRealWeek, now]
  );

  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(390);

  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) setViewportWidth(el.clientWidth);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const axisWidth = 46;
  // Spacious 5-day viewport on mobile; slight peek of Saturday hints horizontal swipe for Sat/Sun!
  const dayColWidth = useMemo(() => {
    const avail = Math.max(260, viewportWidth - axisWidth);
    const divisor = settings.showWeekend ? 5.15 : 5;
    return Math.max(62, Math.floor(avail / divisor));
  }, [viewportWidth, settings.showWeekend]);

  // Auto-scroll horizontally to show weekend if today is Sat/Sun on the current week
  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el || !settings.showWeekend) return;
    if (selectedWeek === currentRealWeek && todayDow >= 6) {
      el.scrollTo({ left: dayColWidth * 2, behavior: 'smooth' });
    }
  }, [selectedWeek, currentRealWeek, todayDow, settings.showWeekend, dayColWidth]);

  const rowHeight = settings.compactMode ? 54 : 64;
  const sectionGap = settings.compactMode ? 16 : 20;
  const periodLayout = useMemo(
    () => buildPeriodLayout(periods, rowHeight, sectionGap),
    [periods, rowHeight, sectionGap]
  );
  const timeLine = useMemo(
    () => computeLiveTimeLinePosition(periods, periodLayout, rowHeight, now),
    [periods, periodLayout, rowHeight, now]
  );
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const isViewingCurrentWeek = selectedWeek === currentRealWeek;

  const openCourseDetail = (course: Course) => {
    setActiveCourse(course);
    setInlineNote(course.note || '');
  };

  const openAddCourse = (prefillDay?: number, prefillPeriod?: number) => {
    setEditingCourse(null);
    setFormName('');
    setFormTeacher('');
    setFormLocation('四工 B204');
    setFormDay(prefillDay ?? todayDow);
    setFormStart(prefillPeriod ?? 1);
    setFormEnd(Math.min(12, (prefillPeriod ?? 1) + 1));
    setFormWeeks('1-16');
    setFormCredit('2.0');
    setFormColor(Math.floor(Math.random() * 10));
    setFormNote('');
    setIsAddModalOpen(true);
  };

  const openEditCourse = (c: Course) => {
    setActiveCourse(null);
    setEditingCourse(c);
    setFormName(c.name);
    setFormTeacher(c.teacher);
    setFormLocation(c.location);
    setFormDay(c.dayOfWeek);
    setFormStart(c.startPeriod);
    setFormEnd(c.endPeriod);
    setFormWeeks(formatWeeksSummary(c.weeks).replace(/周/g, ''));
    setFormCredit(String(c.credit));
    setFormColor(c.colorIndex);
    setFormNote(c.note || '');
    setIsAddModalOpen(true);
  };

  const handleSubmitCourse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    const parsedWeeks = parseWeekString(formWeeks);
    const matched = matchLandmarkByLocation(formLocation, profile.campus);
    const course: Course = {
      id: editingCourse?.id || `custom-${Date.now()}`,
      name: formName.trim(),
      teacher: formTeacher.trim() || '任课教师',
      location: formLocation.trim() || '待定教室',
      buildingId: matched?.id,
      dayOfWeek: formDay,
      startPeriod: Math.min(formStart, formEnd),
      endPeriod: Math.max(formStart, formEnd),
      weeks: parsedWeeks.length ? parsedWeeks : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
      credit: parseFloat(formCredit) || 2.0,
      colorIndex: formColor % 10,
      note: formNote.trim() || undefined,
    };
    onSaveCourse(course);
    setIsAddModalOpen(false);
  };

  const saveInlineNote = () => {
    if (!activeCourse) return;
    const updated = { ...activeCourse, note: inlineNote.trim() || undefined };
    onSaveCourse(updated);
    setActiveCourse(updated);
  };

  const formatPeriodRange = (s: number, e: number) => {
    if (s === 13 && e === 13) return '午间';
    return s === e ? `第${s}节` : `第${s}-${e}节`;
  };

  return (
    <div className="flex flex-col h-full">
      {/* Top Gradient Header (slimmed slightly to give more room to timetable) */}
      <div
        className="px-4 pb-3 text-white shrink-0 shadow-md relative overflow-hidden"
        style={{
          background: theme.primaryGradient,
          paddingTop: 'calc(var(--safe-top) + 10px)',
        }}
      >
        {/* Soft aurora decorative glow orbs */}
        <div className="absolute -right-10 -top-12 w-44 h-44 rounded-full bg-fuchsia-300/18 blur-2xl pointer-events-none" />
        <div className="absolute -left-10 top-12 w-36 h-36 rounded-full bg-amber-300/12 blur-2xl pointer-events-none" />
        <div className="absolute right-16 top-6 w-20 h-20 rounded-full bg-white/10 pointer-events-none" />

        <div className="flex items-center justify-between gap-2 relative z-10">
          <div className="flex items-center gap-1.5">
            {/* Prev / Week Picker / Next */}
            <div className="flex items-center bg-white/16 rounded-2xl backdrop-blur-md p-0.5">
              <button
                onClick={() => setSelectedWeek(Math.max(1, selectedWeek - 1))}
                disabled={selectedWeek <= 1}
                aria-label="上一周"
                title="上一周"
                className="p-1.5 rounded-xl hover:bg-white/20 active:scale-90 transition disabled:opacity-35"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setShowWeekDrawer((v) => !v)}
                className="flex items-center gap-1 px-2 py-1 rounded-xl hover:bg-white/15 active:scale-95 transition"
              >
                <span className="text-base font-bold tracking-tight whitespace-nowrap">
                  第 {selectedWeek} 周
                </span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showWeekDrawer ? 'rotate-180' : ''}`} />
              </button>
              <button
                onClick={() => setSelectedWeek(Math.min(profile.totalWeeks, selectedWeek + 1))}
                disabled={selectedWeek >= profile.totalWeeks}
                aria-label="下一周"
                title="下一周"
                className="p-1.5 rounded-xl hover:bg-white/20 active:scale-90 transition disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {selectedWeek !== currentRealWeek ? (
              <button
                onClick={() => setSelectedWeek(currentRealWeek)}
                className="text-[11px] font-semibold bg-amber-400/95 text-slate-950 px-2.5 py-1 rounded-full active:scale-95 transition shadow-sm whitespace-nowrap"
              >
                回第{currentRealWeek}周
              </button>
            ) : (
              <span className="text-[10.5px] bg-emerald-400/25 border border-emerald-300/40 text-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
                本周
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={onQuickSync}
              disabled={isSyncing}
              title="实时同步课表"
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 active:scale-95 transition relative"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => openAddCourse()}
              title="添加课程"
              className="p-2 rounded-xl bg-white text-purple-900 shadow-sm active:scale-95 transition"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Sub-info line with minimalist live background sync status */}
        <div className="flex items-center justify-between text-[11px] text-white/85 mt-2 relative z-10">
          <span className="truncate">
            南京理工大学 · {profile.campus === 'xiaolingwei' ? '孝陵卫校区' : '江阴校区'}
          </span>
          <button
            onClick={onQuickSync}
            disabled={isSyncing}
            className="shrink-0 flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/12 hover:bg-white/20 transition active:scale-95"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isSyncing
                  ? 'bg-amber-300 animate-ping'
                  : autoSyncEnabled
                    ? 'bg-emerald-300 animate-pulse'
                    : 'bg-slate-300'
              }`}
            />
            <span className="text-[10.5px]">
              {isSyncing ? '后台同步中...' : autoSyncEnabled ? `已自动同步 · ${lastSyncTime}` : `上次同步 ${lastSyncTime}`}
            </span>
          </button>
        </div>

        {/* Minimalist Dismissible Banner ONLY when a real schedule change was captured */}
        {recentChangeBanner && (
          <div className="mt-2.5 rounded-2xl bg-amber-400/20 border border-amber-300/40 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-50 animate-slide-up relative z-10">
            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate font-medium">{recentChangeBanner}</span>
            </div>
            <button
              onClick={onDismissBanner}
              className="p-0.5 rounded-full hover:bg-white/15 shrink-0"
              aria-label="关闭提醒"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Live Next/Current Class Capsule */}
        <div
          onClick={() => liveStatus.course && openCourseDetail(liveStatus.course)}
          className="mt-2.5 rounded-2xl bg-black/22 backdrop-blur-xl border border-white/18 px-3 py-2 cursor-pointer active:scale-[0.99] transition relative z-10 shadow-inner"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    liveStatus.state === 'ongoing'
                      ? 'bg-emerald-400 animate-pulse'
                      : liveStatus.state === 'upcoming'
                        ? 'bg-amber-300 animate-pulse'
                        : 'bg-sky-300'
                  }`}
                />
                <p className="text-xs font-semibold truncate">{liveStatus.label}</p>
              </div>
              <p className="text-[11px] text-white/80 truncate mt-0.5">{liveStatus.subLabel}</p>
            </div>
            {liveStatus.course ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onLocateBuilding(liveStatus.course!.location, liveStatus.course!.buildingId);
                }}
                className="shrink-0 flex items-center gap-1 text-[11px] font-medium bg-white/20 hover:bg-white/30 px-2.5 py-1.5 rounded-xl transition"
              >
                <Navigation className="w-3 h-3" />
                去教室
              </button>
            ) : (
              <div className="shrink-0 px-2.5 py-1 rounded-xl bg-white/12 border border-white/15 text-right">
                <div className="text-xs font-extrabold font-mono leading-none tracking-tight">
                  {timeLine.timeText}
                </div>
                <div className="text-[9px] text-white/75 mt-0.5">
                  周{WEEKDAYS[todayDow - 1]}
                </div>
              </div>
            )}
          </div>
          {(liveStatus.state === 'ongoing' || liveStatus.state === 'upcoming') && (
            <div className="mt-2 h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-300 to-emerald-300 transition-all duration-500"
                style={{ width: `${liveStatus.progressPercent}%` }}
              />
            </div>
          )}
        </div>

        {/* Collapsible Week Picker */}
        {showWeekDrawer && (
          <div className="mt-3 pt-3 border-t border-white/15 animate-slide-up relative z-10">
            <div className="flex items-center justify-between mb-2 text-xs text-white/85">
              <span>选择教学周（1 - {profile.totalWeeks} 周）</span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setSelectedWeek(Math.max(1, selectedWeek - 1))}
                  className="p-1 rounded-lg bg-white/15"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setSelectedWeek(Math.min(profile.totalWeeks, selectedWeek + 1))}
                  className="p-1 rounded-lg bg-white/15"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {Array.from({ length: profile.totalWeeks }, (_, i) => i + 1).map((w) => {
                const isSel = w === selectedWeek;
                const isNow = w === currentRealWeek;
                const count = courses.filter((c) => c.weeks.includes(w)).length;
                return (
                  <button
                    key={w}
                    onClick={() => {
                      setSelectedWeek(w);
                      setShowWeekDrawer(false);
                    }}
                    className={`py-1.5 rounded-xl text-xs font-medium transition relative ${
                      isSel
                        ? 'bg-white text-purple-900 shadow font-bold'
                        : 'bg-white/12 text-white hover:bg-white/20'
                    }`}
                  >
                    第{w}周
                    <span className="block text-[9px] opacity-70">{count}节</span>
                    {isNow && (
                      <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Main 2D-Scrollable Timetable Grid (Mon-Fri spacious in view, swipe left for Sat/Sun!) */}
      <div
        ref={gridScrollRef}
        className="flex-1 min-h-0 overflow-auto no-scrollbar relative"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <div style={{ width: `${axisWidth + visibleDays * dayColWidth}px` }}>
          {/* Sticky Top Weekday Header Row */}
          <div
            className="sticky top-0 z-30 flex border-b shadow-2xs"
            style={{
              backgroundColor: theme.cardBg,
              borderColor: theme.border,
            }}
          >
            {/* Top-Left Sticky Month Corner */}
            <div
              className="sticky left-0 z-40 shrink-0 flex flex-col items-center justify-center text-[11px] font-bold border-r py-2"
              style={{
                width: `${axisWidth}px`,
                backgroundColor: theme.cardBg,
                borderColor: theme.border,
                color: theme.textSecondary,
              }}
            >
              <span>{weekDates[0].getMonth() + 1}月</span>
            </div>

            {Array.from({ length: visibleDays }, (_, idx) => {
              const dow = idx + 1;
              const date = weekDates[idx];
              const isToday = isViewingCurrentWeek && dow === todayDow;
              return (
                <div
                  key={dow}
                  style={{ width: `${dayColWidth}px` }}
                  className="shrink-0 py-1.5 px-1 flex items-center justify-center select-none"
                >
                  <div
                    className={`w-full py-1 rounded-2xl flex flex-col items-center justify-center transition ${
                      isToday ? 'shadow-md' : ''
                    }`}
                    style={
                      isToday
                        ? { background: theme.primaryGradient, color: '#FFFFFF' }
                        : { color: theme.textPrimary }
                    }
                  >
                    <span className="text-xs font-bold">周{WEEKDAYS[idx]}</span>
                    <span
                      className="text-[10px] mt-0.5 font-medium"
                      style={{ color: isToday ? 'rgba(255,255,255,0.92)' : theme.textSecondary }}
                    >
                      {isToday ? `${date.getDate()}·今` : `${date.getDate()}日`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Timetable Body: Sticky Left Time Axis + Spacious Day Columns */}
          <div className="flex relative" style={{ height: `${periodLayout.totalHeight}px` }}>
            {/* Sticky Left Period Time Axis + Pinned Live Clock Pill */}
            <div
              className="sticky left-0 z-[25] shrink-0 relative border-r"
              style={{
                width: `${axisWidth}px`,
                height: `${periodLayout.totalHeight}px`,
                backgroundColor: theme.surfaceBg,
                borderColor: theme.border,
              }}
            >
              {periods.map((p) => {
                const isCurrentPeriod = isViewingCurrentWeek && timeLine.activePeriod === p.period;
                const isNoon = p.section === 'noon';
                return (
                  <div
                    key={p.period}
                    style={{
                      top: `${periodLayout.topOfPeriod(p.period)}px`,
                      height: `${periodLayout.heightOfPeriod(p.period)}px`,
                      borderColor: theme.border,
                      backgroundColor: isNoon
                        ? theme.isDark
                          ? 'rgba(148, 163, 184, 0.06)'
                          : 'rgba(91, 42, 134, 0.04)'
                        : 'transparent',
                    }}
                    className="absolute inset-x-0 flex flex-col items-center justify-center border-b border-dashed"
                  >
                    <span
                      className="text-xs font-extrabold leading-none"
                      style={{ color: isCurrentPeriod ? '#F43F5E' : isNoon ? theme.primary : theme.textPrimary }}
                    >
                      {p.label ?? p.period}
                    </span>
                    <span className="text-[9px] mt-1 leading-none font-medium" style={{ color: theme.textSecondary }}>
                      {p.start}
                    </span>
                    <span className="text-[8.5px] mt-0.5 opacity-65 leading-none" style={{ color: theme.textSecondary }}>
                      {p.end}
                    </span>
                  </div>
                );
              })}

              {/* Sticky Live Clock Pill pinned to the Left Time Axis */}
              {isViewingCurrentWeek && (
                <div
                  className="absolute inset-x-0.5 pointer-events-none z-40"
                  style={{ top: `${timeLine.y}px`, transform: 'translateY(-50%)' }}
                >
                  <div
                    className="w-full py-[2.5px] rounded-full text-center text-[9.5px] font-extrabold font-mono text-white shadow-md"
                    style={{
                      background: 'linear-gradient(135deg, #F43F5E 0%, #EC4899 100%)',
                      boxShadow: '0 2px 8px rgba(244, 63, 94, 0.45)',
                    }}
                  >
                    {timeLine.timeText}
                  </div>
                </div>
              )}
            </div>

            {/* Day Columns Track */}
            <div
              className="flex relative"
              style={{
                width: `${visibleDays * dayColWidth}px`,
                height: `${periodLayout.totalHeight}px`,
              }}
            >
              {/* Section Break Labels (晚间) */}
              {periodLayout.sectionBreaks.map((sb) => (
                <div
                  key={sb.afterPeriod}
                  style={{
                    top: `${sb.y}px`,
                    height: `${sectionGap}px`,
                    backgroundColor: theme.isDark
                      ? 'rgba(148, 163, 184, 0.05)'
                      : 'rgba(91, 42, 134, 0.035)',
                    borderColor: theme.border,
                  }}
                  className="absolute inset-x-0 pointer-events-none flex items-center justify-start pl-3 border-y z-[2]"
                >
                  <span
                    className="text-[9.5px] font-semibold tracking-wider"
                    style={{ color: theme.textSecondary, opacity: 0.72 }}
                  >
                    {sb.label}
                  </span>
                </div>
              ))}

              {/* Full-Width Subtle Dashed Current-Time Reference Line */}
              {isViewingCurrentWeek && (
                <div
                  className="absolute inset-x-0 pointer-events-none z-20 border-t border-dashed"
                  style={{
                    top: `${timeLine.y}px`,
                    borderColor: theme.isDark
                      ? 'rgba(244, 63, 94, 0.36)'
                      : 'rgba(244, 63, 94, 0.32)',
                  }}
                />
              )}

              {/* Day Columns */}
              {Array.from({ length: visibleDays }, (_, idx) => {
                const dow = idx + 1;
                const isToday = isViewingCurrentWeek && dow === todayDow;
                const curWeekCol = courses.filter(
                  (c) => c.dayOfWeek === dow && c.weeks.includes(selectedWeek)
                );

                const occupiedPeriods = new Set<number>();
                curWeekCol.forEach((c) => {
                  for (let p = c.startPeriod; p <= c.endPeriod; p++) occupiedPeriods.add(p);
                });

                const nonCurCol: Course[] = [];
                if (settings.showNonCurrentWeek) {
                  const nonCurOccupied = new Set<number>();
                  courses
                    .filter((c) => c.dayOfWeek === dow && !c.weeks.includes(selectedWeek))
                    .forEach((c) => {
                      let overlapsCurrent = false;
                      let overlapsOtherNonCur = false;
                      for (let p = c.startPeriod; p <= c.endPeriod; p++) {
                        if (occupiedPeriods.has(p)) overlapsCurrent = true;
                        if (nonCurOccupied.has(p)) overlapsOtherNonCur = true;
                      }
                      if (!overlapsCurrent && !overlapsOtherNonCur) {
                        nonCurCol.push(c);
                        for (let p = c.startPeriod; p <= c.endPeriod; p++) nonCurOccupied.add(p);
                      }
                    });
                }

                const sortedColCourses = [...nonCurCol, ...curWeekCol];

                return (
                  <div
                    key={dow}
                    className="relative shrink-0 border-r"
                    style={{
                      width: `${dayColWidth}px`,
                      borderColor: theme.border,
                      backgroundColor: isToday
                        ? theme.isDark
                          ? 'rgba(157, 107, 255, 0.08)'
                          : 'rgba(124, 58, 237, 0.045)'
                        : 'transparent',
                    }}
                  >
                    {/* Elapsed-Time Soft Veil on Today's Column */}
                    {isToday && timeLine.y > 4 && (
                      <div
                        className="absolute inset-x-0 top-0 pointer-events-none z-[1]"
                        style={{
                          height: `${timeLine.y}px`,
                          background: theme.isDark
                            ? 'linear-gradient(180deg, rgba(244, 63, 94, 0.04) 0%, rgba(244, 63, 94, 0.09) 100%)'
                            : 'linear-gradient(180deg, rgba(244, 63, 94, 0.025) 0%, rgba(244, 63, 94, 0.065) 100%)',
                        }}
                      />
                    )}

                    {/* Clickable Background Period Slots */}
                    {periods.map((p) => (
                      <div
                        key={p.period}
                        onClick={() => openAddCourse(dow, p.period)}
                        style={{
                          top: `${periodLayout.topOfPeriod(p.period)}px`,
                          height: `${periodLayout.heightOfPeriod(p.period)}px`,
                          borderColor: theme.border,
                          backgroundColor:
                            p.section === 'noon'
                              ? theme.isDark
                                ? 'rgba(148, 163, 184, 0.04)'
                                : 'rgba(91, 42, 134, 0.025)'
                              : 'transparent',
                        }}
                        className="absolute inset-x-0 border-b border-dashed cursor-pointer hover:bg-purple-500/5 transition"
                      />
                    ))}

                    {/* Spacious Glassmorphic Course Cards */}
                    {sortedColCourses.map((course) => {
                      const isInCurrentWeek = course.weeks.includes(selectedWeek);
                      const pal = palettes[course.colorIndex % palettes.length];
                      const span = course.endPeriod - course.startPeriod + 1;
                      const showNonCurBadge = !isInCurrentWeek && span >= 2;
                      const hasBadge = (Boolean(course.updatedTag) && isInCurrentWeek) || showNonCurBadge;
                      const top = periodLayout.topOfPeriod(course.startPeriod) + 3;
                      const bottom = periodLayout.bottomOfPeriod(course.endPeriod) - 3;
                      const height = Math.max(32, bottom - top);

                      const startSlot = periods.find((p) => p.period === course.startPeriod);
                      const endSlot = periods.find((p) => p.period === course.endPeriod);
                      const isOngoing =
                        isToday &&
                        isInCurrentWeek &&
                        startSlot &&
                        endSlot &&
                        nowMinutes >= parseTimeToMinutes(startSlot.start) &&
                        nowMinutes <= parseTimeToMinutes(endSlot.end);
                      const isPastToday =
                        isToday &&
                        isInCurrentWeek &&
                        endSlot &&
                        nowMinutes > parseTimeToMinutes(endSlot.end);

                      return (
                        <button
                          key={course.id}
                          onClick={() => openCourseDetail(course)}
                          style={{
                            top: `${top}px`,
                            height: `${height}px`,
                            background: isInCurrentWeek
                              ? pal.bg
                              : theme.isDark
                                ? 'rgba(148,163,184,0.10)'
                                : '#F1F5F9',
                            border: isOngoing
                              ? '1.5px solid #F43F5E'
                              : isInCurrentWeek
                                ? `1px solid ${theme.isDark ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.88)'}`
                                : `1px dashed ${theme.isDark ? 'rgba(148,163,184,0.22)' : 'rgba(148,163,184,0.35)'}`,
                            boxShadow: isOngoing
                              ? '0 0 14px rgba(244, 63, 94, 0.35)'
                              : isInCurrentWeek
                                ? `0 4px 12px -2px ${pal.glow}`
                                : 'none',
                            color: isInCurrentWeek ? pal.text : theme.textSecondary,
                            opacity: isInCurrentWeek ? (isPastToday ? 0.86 : 1) : 0.56,
                            zIndex: isOngoing ? 18 : isInCurrentWeek ? 10 : 5,
                          }}
                          className="absolute inset-x-[3px] rounded-2xl pl-2.5 pr-1.5 py-1.5 text-left flex flex-col justify-between overflow-hidden active:scale-[0.97] transition"
                        >
                          {/* Sleek Rounded Vertical Accent Pill */}
                          <span
                            className="absolute left-[4px] top-2 bottom-2 w-[3px] rounded-full"
                            style={{
                              backgroundColor: isOngoing
                                ? '#F43F5E'
                                : isInCurrentWeek
                                  ? pal.border
                                  : '#94A3B8',
                            }}
                          />
                          <div className="min-h-0 overflow-hidden pl-0.5">
                            {isOngoing && (
                              <span className="inline-flex items-center gap-0.5 text-[8.5px] leading-tight font-bold px-1.5 py-[1px] rounded-full bg-rose-500 text-white mb-0.5">
                                <span className="w-1 h-1 rounded-full bg-white animate-ping" />
                                上课中
                              </span>
                            )}
                            {!isOngoing && course.updatedTag && isInCurrentWeek && (
                              <span className="inline-block text-[8.5px] leading-tight font-bold px-1 py-[1px] rounded bg-rose-500 text-white mb-0.5">
                                {course.updatedTag === 'room-changed'
                                  ? '换教室'
                                  : course.updatedTag === 'new'
                                    ? '新增'
                                    : '调课'}
                              </span>
                            )}
                            {showNonCurBadge && (
                              <span className="inline-block text-[8.5px] leading-tight px-1.5 py-[1px] rounded bg-slate-400/25 mb-0.5">
                                非本周
                              </span>
                            )}
                            <p
                              className={`text-[11.5px] font-bold leading-snug break-words ${
                                span === 1
                                  ? 'line-clamp-1'
                                  : (hasBadge || isOngoing) && span <= 2
                                    ? 'line-clamp-2'
                                    : 'line-clamp-3'
                              }`}
                            >
                              {course.name}
                            </p>
                          </div>
                          <div className="mt-1 shrink-0 pl-0.5">
                            <p
                              className={`text-[10px] font-semibold leading-tight opacity-90 ${
                                span === 1 || ((hasBadge || isOngoing) && span <= 2) ? 'truncate' : 'line-clamp-2'
                              }`}
                            >
                              @{course.location}
                            </p>
                            {(!hasBadge && !isOngoing && height >= 108) || span >= 3 ? (
                              <p className="text-[9px] truncate opacity-75 mt-0.5">{course.teacher}</p>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}

                    {/* Bold Glowing Live Current-Time Bar on TODAY's Column */}
                    {isToday && (
                      <div
                        className="absolute inset-x-0 pointer-events-none z-[22] flex items-center"
                        style={{ top: `${timeLine.y}px`, transform: 'translateY(-50%)' }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full -ml-[5px] shrink-0 relative"
                          style={{
                            backgroundColor: '#F43F5E',
                            boxShadow: '0 0 0 3px rgba(244, 63, 94, 0.28), 0 0 10px rgba(244, 63, 94, 0.85)',
                          }}
                        />
                        <div
                          className="h-[2.5px] flex-1 rounded-r-full"
                          style={{
                            background: 'linear-gradient(90deg, #F43F5E 0%, #EC4899 55%, #F59E0B 100%)',
                            boxShadow: '0 0 10px rgba(244, 63, 94, 0.75)',
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Course Detail Bottom Sheet */}
      {activeCourse && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end justify-center"
          onClick={() => setActiveCourse(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl p-5 shadow-2xl animate-slide-up max-h-[85vh] overflow-y-auto"
            style={{
              backgroundColor: theme.cardBg,
              paddingBottom: 'calc(var(--safe-bottom) + 20px)',
            }}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300/60 mx-auto mb-4" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
                    {activeCourse.name}
                  </h3>
                  {activeCourse.updatedTag && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500 text-white">
                      最新变更
                    </span>
                  )}
                </div>
                <p className="text-xs mt-1" style={{ color: theme.textSecondary }}>
                  {activeCourse.courseCode ? `${activeCourse.courseCode} · ` : ''}
                  {activeCourse.credit.toFixed(1)} 学分
                </p>
              </div>
              <button
                onClick={() => setActiveCourse(null)}
                className="p-1.5 rounded-full"
                style={{ backgroundColor: theme.surfaceBg, color: theme.textSecondary }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeCourse.updatedMessage && (
              <div className="mt-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 flex items-center gap-2">
                <Bell className="w-4 h-4 shrink-0" />
                <span>{activeCourse.updatedMessage}</span>
              </div>
            )}

            <div
              className="mt-4 rounded-2xl p-3.5 space-y-2.5 text-xs"
              style={{ backgroundColor: theme.surfaceBg, color: theme.textPrimary }}
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2" style={{ color: theme.textSecondary }}>
                  <MapPin className="w-4 h-4" style={{ color: theme.primary }} />
                  上课地点
                </span>
                <span className="font-semibold">{activeCourse.location}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2" style={{ color: theme.textSecondary }}>
                  <Clock className="w-4 h-4" style={{ color: theme.primary }} />
                  上课时间
                </span>
                <span className="font-semibold">
                  周{WEEKDAYS[activeCourse.dayOfWeek - 1]} {formatPeriodRange(activeCourse.startPeriod, activeCourse.endPeriod)} (
                  {periods.find((p) => p.period === activeCourse.startPeriod)?.start}-
                  {periods.find((p) => p.period === activeCourse.endPeriod)?.end})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2" style={{ color: theme.textSecondary }}>
                  <CalendarDays className="w-4 h-4" style={{ color: theme.primary }} />
                  上课周次
                </span>
                <span className="font-semibold">{formatWeeksSummary(activeCourse.weeks)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2" style={{ color: theme.textSecondary }}>
                  <User className="w-4 h-4" style={{ color: theme.primary }} />
                  授课教师
                </span>
                <span className="font-semibold">{activeCourse.teacher}</span>
              </div>
            </div>

            {/* Course Note Editor */}
            <div className="mt-4">
              <label className="text-xs font-semibold block mb-1.5" style={{ color: theme.textPrimary }}>
                课堂笔记 / 作业备忘
              </label>
              <div className="flex gap-2">
                <input
                  value={inlineNote}
                  onChange={(e) => setInlineNote(e.target.value)}
                  placeholder="记录作业截止时间、带实验工具、重点章节..."
                  className="flex-1 text-xs rounded-xl px-3 py-2.5 border outline-none"
                  style={{
                    backgroundColor: theme.surfaceBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                />
                <button
                  onClick={saveInlineNote}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white shrink-0"
                  style={{ background: theme.primaryGradient }}
                >
                  保存
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-3 gap-2.5 mt-5">
              <button
                onClick={() => {
                  const loc = activeCourse.location;
                  const bid = activeCourse.buildingId;
                  setActiveCourse(null);
                  onLocateBuilding(loc, bid);
                }}
                className="py-2.5 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 shadow-sm"
                style={{ background: theme.primaryGradient }}
              >
                <Navigation className="w-3.5 h-3.5" />
                校园地图
              </button>
              <button
                onClick={() => openEditCourse(activeCourse)}
                className="py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border"
                style={{
                  backgroundColor: theme.surfaceBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                }}
              >
                <Edit3 className="w-3.5 h-3.5" />
                编辑课程
              </button>
              <button
                onClick={() => {
                  onDeleteCourse(activeCourse.id);
                  setActiveCourse(null);
                }}
                className="py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-rose-500/12 text-rose-500"
              >
                <Trash2 className="w-3.5 h-3.5" />
                删除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Course Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-2"
          onClick={() => setIsAddModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitCourse}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl p-5 shadow-2xl animate-slide-up max-h-[88vh] overflow-y-auto space-y-3"
            style={{ backgroundColor: theme.cardBg }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                {editingCourse ? '编辑课程信息' : '新增课程'}
              </h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1.5 rounded-full"
                style={{ backgroundColor: theme.surfaceBg, color: theme.textSecondary }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                  课程名称 *
                </label>
                <input
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="例如：编译原理"
                  className="w-full rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                    教室地点（自动关联地图）
                  </label>
                  <input
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="四工 B204"
                    className="w-full rounded-xl px-3 py-2.5 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                </div>
                <div>
                  <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                    授课教师
                  </label>
                  <input
                    value={formTeacher}
                    onChange={(e) => setFormTeacher(e.target.value)}
                    placeholder="张老师"
                    className="w-full rounded-xl px-3 py-2.5 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                    星期
                  </label>
                  <select
                    value={formDay}
                    onChange={(e) => setFormDay(Number(e.target.value))}
                    className="w-full rounded-xl px-2.5 py-2.5 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  >
                    {WEEKDAYS.map((w, i) => (
                      <option key={w} value={i + 1}>
                        周{w}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                    开始节次
                  </label>
                  <select
                    value={formStart}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setFormStart(v);
                      if (v > formEnd) setFormEnd(v);
                    }}
                    className="w-full rounded-xl px-2.5 py-2.5 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  >
                    {periods.map((p) => (
                      <option key={p.period} value={p.period}>
                        {p.label ? '午间' : `第${p.period}节`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                    结束节次
                  </label>
                  <select
                    value={formEnd}
                    onChange={(e) => setFormEnd(Number(e.target.value))}
                    className="w-full rounded-xl px-2.5 py-2.5 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  >
                    {periods.map((p) => (
                      <option key={p.period} value={p.period}>
                        {p.label ? '午间' : `第${p.period}节`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                    周次（如 1-16 或 1-15单）
                  </label>
                  <input
                    value={formWeeks}
                    onChange={(e) => setFormWeeks(e.target.value)}
                    className="w-full rounded-xl px-3 py-2.5 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                </div>
                <div>
                  <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                    学分
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={formCredit}
                    onChange={(e) => setFormCredit(e.target.value)}
                    className="w-full rounded-xl px-3 py-2.5 border outline-none"
                    style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                  />
                </div>
              </div>

              <div>
                <label className="font-medium block mb-1.5" style={{ color: theme.textSecondary }}>
                  卡片配色
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {palettes.map((pal, idx) => (
                    <button
                      type="button"
                      key={idx}
                      onClick={() => setFormColor(idx)}
                      className={`w-7 h-7 rounded-full border-2 transition ${
                        formColor === idx ? 'scale-110 ring-2 ring-purple-400' : 'opacity-80'
                      }`}
                      style={{ backgroundColor: pal.border, borderColor: '#fff' }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="font-medium block mb-1" style={{ color: theme.textSecondary }}>
                  备注
                </label>
                <input
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="可选备注信息"
                  className="w-full rounded-xl px-3 py-2.5 border outline-none"
                  style={{ backgroundColor: theme.surfaceBg, borderColor: theme.border, color: theme.textPrimary }}
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-md active:scale-[0.99] transition"
              style={{ background: theme.primaryGradient }}
            >
              {editingCourse ? '保存修改' : '确认添加到课表'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
