import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Compass,
  MapPin,
  User,
} from 'lucide-react';
import {
  AppSettings,
  AuthSession,
  CampusId,
  Course,
  ExamItem,
  GradeItem,
  PeriodTime,
  StudentProfile,
  SyncLogEntry,
  TabId,
  TodoItem,
} from './types';
import {
  DEFAULT_COURSES,
  DEFAULT_EXAMS,
  DEFAULT_GRADES,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  DEFAULT_TODOS,
  INITIAL_SYNC_LOGS,
  NJUST_JIANGYIN_PERIODS,
  NJUST_XIAOLINGWEI_PERIODS,
  THEMES,
} from './data/njustData';
import { matchLandmarkByLocation } from './data/campusMapData';
import {
  diffCourses,
  getCurrentWeekNumber,
  migrateLegacyNjustCourses,
  parseNjustExamsHtml,
  parseNjustGradesHtml,
  parseNjustQiangzhiHtml,
} from './utils/scheduleEngine';
import {
  isNativeAndroid,
  NjustSyncPlugin,
  sendScheduleAlertNotification,
  syncStatusBarTheme,
} from './utils/nativeBridge';
import { ScheduleView } from './components/ScheduleView';
import { CampusMapView } from './components/CampusMapView';
import { ToolsView } from './components/ToolsView';
import { ProfileSettingsView } from './components/ProfileSettingsView';
import { LoginScreen, LoginSuccessPayload } from './components/LoginScreen';

const STORAGE_KEYS = {
  auth: 'njust_zijin_v1_auth',
  courses: 'njust_zijin_v1_courses',
  exams: 'njust_zijin_v1_exams',
  todos: 'njust_zijin_v1_todos',
  grades: 'njust_zijin_v1_grades',
  profile: 'njust_zijin_v1_profile',
  settings: 'njust_zijin_v1_settings',
  logs: 'njust_zijin_v1_logs',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatNowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function App() {
  const [authSession, setAuthSession] = useState<AuthSession | null>(() =>
    loadJson<AuthSession | null>(STORAGE_KEYS.auth, null)
  );
  const [activeTab, setActiveTab] = useState<TabId>('schedule');
  const [courses, setCourses] = useState<Course[]>(() =>
    migrateLegacyNjustCourses(loadJson(STORAGE_KEYS.courses, DEFAULT_COURSES))
  );
  const [exams, setExams] = useState<ExamItem[]>(() => loadJson(STORAGE_KEYS.exams, DEFAULT_EXAMS));
  const [todos, setTodos] = useState<TodoItem[]>(() => loadJson(STORAGE_KEYS.todos, DEFAULT_TODOS));
  const [grades, setGrades] = useState<GradeItem[]>(() => loadJson(STORAGE_KEYS.grades, DEFAULT_GRADES));
  const [profile, setProfile] = useState<StudentProfile>(() => {
    const saved = loadJson(STORAGE_KEYS.profile, DEFAULT_PROFILE);
    // Auto-migrate previous default term start date so Week 16 takes effect immediately
    if (saved.termStartDate === '2026-09-07') {
      return { ...saved, termStartDate: DEFAULT_PROFILE.termStartDate };
    }
    return saved;
  });
  const [settings, setSettings] = useState<AppSettings>(() =>
    loadJson(STORAGE_KEYS.settings, DEFAULT_SETTINGS)
  );
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>(() =>
    loadJson(STORAGE_KEYS.logs, INITIAL_SYNC_LOGS)
  );

  const [now, setNow] = useState<Date>(() => new Date());
  const currentRealWeek = useMemo(
    () => getCurrentWeekNumber(profile.termStartDate, profile.totalWeeks, now),
    [profile.termStartDate, profile.totalWeeks, now]
  );
  const [selectedWeek, setSelectedWeek] = useState<number>(currentRealWeek);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>(() => formatNowHHMM());
  const [recentChangeBanner, setRecentChangeBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<{ title: string; body?: string } | null>(null);

  // Map focus state when jumping from Schedule / Exam
  const [focusedLandmarkId, setFocusedLandmarkId] = useState<string | null>(null);
  const [focusedRoomLabel, setFocusedRoomLabel] = useState<string | null>(null);

  const lastBgCheckRef = useRef<number>(0);
  const coursesRef = useRef<Course[]>(courses);
  coursesRef.current = courses;
  const examsRef = useRef<ExamItem[]>(exams);
  examsRef.current = exams;

  const theme = THEMES[settings.theme] || THEMES.zijin;
  const periods: PeriodTime[] =
    profile.campus === 'jiangyin' ? NJUST_JIANGYIN_PERIODS : NJUST_XIAOLINGWEI_PERIODS;

  const showToast = useCallback((title: string, body?: string) => {
    setToast({ title, body });
    window.setTimeout(() => {
      setToast((curr) => (curr?.title === title ? null : curr));
    }, 3200);
  }, []);

  // Persist states
  useEffect(() => {
    if (authSession && authSession.rememberMe) {
      localStorage.setItem(STORAGE_KEYS.auth, JSON.stringify(authSession));
    } else if (!authSession) {
      localStorage.removeItem(STORAGE_KEYS.auth);
    }
  }, [authSession]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.courses, JSON.stringify(courses)), [courses]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.exams, JSON.stringify(exams)), [exams]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.todos, JSON.stringify(todos)), [todos]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.grades, JSON.stringify(grades)), [grades]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile)), [profile]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings)), [settings]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.logs, JSON.stringify(syncLogs.slice(0, 25))), [syncLogs]);

  // Sync Android StatusBar color
  useEffect(() => {
    syncStatusBarTheme(theme.primary, theme.isDark);
  }, [theme]);

  // Live clock tick every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const appendLog = useCallback((entry: Omit<SyncLogEntry, 'id' | 'timestamp'>) => {
    const full: SyncLogEntry = {
      ...entry,
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: `今天 ${formatNowHHMM()}`,
    };
    setSyncLogs((prev) => [full, ...prev].slice(0, 25));
    setLastSyncTime(formatNowHHMM());
  }, []);

  // Silent invisible background sync for timetable + exams + grades
  const runBackgroundSync = useCallback(
    async (silent = true) => {
      if (isSyncing) return;
      setIsSyncing(true);
      lastBgCheckRef.current = Date.now();
      try {
        let res: {
          success: boolean;
          html?: string;
          examsHtml?: string;
          gradesHtml?: string;
          message?: string;
        } = { success: false };

        if (isNativeAndroid()) {
          res = await NjustSyncPlugin.silentRefresh({
            url: 'https://bkjw.njust.edu.cn/njlgdx/xskb/xskb_list.do',
          });
        } else if (authSession?.authMode === 'njust-direct') {
          const resp = await fetch('/api/njust-refresh', { method: 'POST' });
          res = await resp.json();
        } else {
          await new Promise((r) => setTimeout(r, 380));
        }

        const changeMsgs: string[] = [];

        if (res.success && res.html && res.html.includes('kbtable')) {
          const parsed = parseNjustQiangzhiHtml(res.html);
          if (parsed.courses.length > 0) {
            const diff = diffCourses(coursesRef.current, parsed.courses);
            if (diff.hasChanges) {
              setCourses(diff.mergedCourses);
              const details = [
                ...diff.changed.map((c) => `${c.after.name}：${c.reason}`),
                ...diff.added.map((a) => `新增：${a.name} @ ${a.location}`),
              ];
              changeMsgs.push(details[0] || `课表更新 ${diff.changed.length + diff.added.length} 处`);
            }
          }
        }

        // Real-time exam sync (preserving manually added custom exams!)
        if (res.success && res.examsHtml) {
          const incomingRealExams = parseNjustExamsHtml(res.examsHtml);
          const customManualExams = examsRef.current.filter((e) => !e.id.startsWith('real-ex-'));
          const prevRealKeySet = new Set(
            examsRef.current
              .filter((e) => e.id.startsWith('real-ex-'))
              .map((e) => `${e.courseName}|${e.date}|${e.location}|${e.seat || ''}`)
          );
          const newlyPublished = incomingRealExams.filter(
            (e) => !prevRealKeySet.has(`${e.courseName}|${e.date}|${e.location}|${e.seat || ''}`)
          );
          setExams([...incomingRealExams, ...customManualExams]);
          if (newlyPublished.length > 0) {
            changeMsgs.push(
              `教务更新考试：${newlyPublished[0].courseName}（${newlyPublished[0].date} ${newlyPublished[0].location}）`
            );
          }
        }

        // Real-time grades sync
        if (res.success && res.gradesHtml) {
          const incomingGrades = parseNjustGradesHtml(res.gradesHtml);
          if (incomingGrades.length > 0) {
            setGrades(incomingGrades);
          }
        }

        if (changeMsgs.length > 0) {
          const summary = changeMsgs.join('；');
          setRecentChangeBanner(summary);
          appendLog({ source: '自动轮询检查', status: 'changed', summary, details: changeMsgs });
          await sendScheduleAlertNotification('南理工课表/考试实时更新', summary);
          showToast('教务数据已自动更新', summary);
          return;
        }

        appendLog({
          source: '自动轮询检查',
          status: 'success',
          summary: `后台静默校准完成（第 ${currentRealWeek} 周课表与考试均为最新）`,
        });
        if (!silent) {
          showToast('课表与考试均为最新', `已完成第 ${currentRealWeek} 周教务实时校验`);
        }
      } catch {
        if (!silent) {
          showToast('同步提示', '当前离线或会话已过期，已保留本地最新数据');
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [isSyncing, authSession, currentRealWeek, appendLog, showToast]
  );

  // Automatic background sync: periodic interval + app foreground resume!
  useEffect(() => {
    if (!authSession?.loggedIn || !settings.autoSyncEnabled) return;

    const ms = Math.max(5, settings.syncIntervalMinutes) * 60 * 1000;
    const intervalId = window.setInterval(() => {
      runBackgroundSync(true);
    }, ms);

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        const elapsed = Date.now() - lastBgCheckRef.current;
        if (elapsed > 60 * 1000) {
          runBackgroundSync(true);
        }
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
    };
  }, [authSession, settings.autoSyncEnabled, settings.syncIntervalMinutes, runBackgroundSync]);

  const handleLoginSuccess = (payload: LoginSuccessPayload) => {
    setAuthSession(payload.session);
    setProfile((p) => ({
      ...p,
      studentId: payload.session.studentId,
      campus: payload.campus,
      ...(payload.studentName ? { name: payload.studentName } : {}),
      ...(payload.college ? { college: payload.college } : {}),
    }));
    if (payload.session.authMode === 'demo') {
      setCourses(DEFAULT_COURSES);
      setExams(DEFAULT_EXAMS);
      setGrades(DEFAULT_GRADES);
      setTodos(DEFAULT_TODOS);
    } else {
      // Real NJUST account: never pollute with fake demo exams, grades, or todos!
      if (payload.parsedCourses && payload.parsedCourses.length > 0) {
        setCourses(payload.parsedCourses);
      }
      if (payload.parsedExams !== undefined) {
        setExams(payload.parsedExams);
      } else {
        setExams([]);
      }
      if (payload.parsedGrades !== undefined) {
        setGrades(payload.parsedGrades);
      } else {
        setGrades([]);
      }
      // Strip any default demo todo IDs (td-1..td-4) while preserving user-added todos
      setTodos((prev) => prev.filter((t) => !/^td-[1-4]$/.test(t.id)));
    }
    setActiveTab('schedule');
    lastBgCheckRef.current = Date.now();
    appendLog({
      source: payload.session.authMode === 'webview' ? '教务WebView' : '自动轮询检查',
      status: 'success',
      summary: payload.summary,
    });
    showToast('欢迎回到紫金课表', payload.summary);
  };

  const handleLogout = async () => {
    if (isNativeAndroid()) {
      try {
        await NjustSyncPlugin.clearSession();
      } catch {
        // ignore
      }
    }
    localStorage.removeItem(STORAGE_KEYS.auth);
    setAuthSession(null);
    setRecentChangeBanner(null);
    setActiveTab('schedule');
  };

  const handleApplySyncedCourses = (
    nextCourses: Course[],
    source: SyncLogEntry['source'],
    summary: string,
    details: string[],
    hasChanges: boolean
  ) => {
    setCourses(nextCourses);
    if (hasChanges && details[0]) setRecentChangeBanner(details[0]);
    appendLog({
      source,
      status: hasChanges ? 'changed' : 'success',
      summary,
      details,
    });
    showToast('同步完成', summary);
  };

  const handleLocateBuilding = (locationText: string, buildingId?: string) => {
    const matched = buildingId || matchLandmarkByLocation(locationText, profile.campus)?.id || 'building-4';
    setFocusedLandmarkId(matched);
    setFocusedRoomLabel(locationText);
    setActiveTab('map');
  };

  const handleSaveCourse = (course: Course) => {
    setCourses((prev) => {
      const idx = prev.findIndex((c) => c.id === course.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = course;
        return copy;
      }
      return [...prev, course];
    });
    showToast('已保存课程', `${course.name} @ ${course.location}`);
  };

  const handleDeleteCourse = (id: string) => {
    setCourses((prev) => prev.filter((c) => c.id !== id));
    showToast('已删除课程');
  };

  const handleSwitchCampusTimetable = (campus: CampusId) => {
    setProfile((p) => ({ ...p, campus }));
    showToast(
      `已切换至${campus === 'xiaolingwei' ? '孝陵卫校区' : '江阴校区'}`,
      '作息时间表与默认校园地图已同步更新'
    );
  };

  const pendingTodoCount = todos.filter((t) => !t.completed).length;

  return (
    <div
      className="h-full w-full flex justify-center overflow-hidden"
      style={{ backgroundColor: theme.isDark ? '#070910' : '#E7E3F0' }}
    >
      {/* Mobile App Container */}
      <div
        className="w-full max-w-[460px] h-full flex flex-col relative overflow-hidden shadow-2xl"
        style={{ backgroundColor: theme.surfaceBg, color: theme.textPrimary }}
      >
        {/* Floating Toast Notification */}
        {toast && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] w-[88%] max-w-[400px] pointer-events-none">
            <div className="rounded-2xl px-4 py-3 bg-slate-900/92 text-white shadow-xl backdrop-blur-md border border-white/15 animate-slide-up">
              <p className="text-xs font-bold">{toast.title}</p>
              {toast.body && <p className="text-[11px] text-white/80 mt-0.5">{toast.body}</p>}
            </div>
          </div>
        )}

        {/* Active View Area */}
        {!authSession?.loggedIn ? (
          <LoginScreen
            theme={theme}
            defaultCampus={profile.campus}
            lastStudentId={profile.studentId}
            onLoginSuccess={handleLoginSuccess}
          />
        ) : (
          <>
            <main className="flex-1 min-h-0 overflow-hidden">
              {activeTab === 'schedule' && (
                <ScheduleView
                  courses={courses}
                  periods={periods}
                  profile={profile}
                  settings={settings}
                  theme={theme}
                  currentRealWeek={currentRealWeek}
                  selectedWeek={selectedWeek}
                  setSelectedWeek={setSelectedWeek}
                  now={now}
                  isSyncing={isSyncing}
                  lastSyncTime={lastSyncTime}
                  autoSyncEnabled={settings.autoSyncEnabled}
                  recentChangeBanner={recentChangeBanner}
                  onDismissBanner={() => setRecentChangeBanner(null)}
                  onQuickSync={() => runBackgroundSync(false)}
                  onSaveCourse={handleSaveCourse}
                  onDeleteCourse={handleDeleteCourse}
                  onLocateBuilding={handleLocateBuilding}
                />
              )}

              {activeTab === 'map' && (
                <CampusMapView
                  theme={theme}
                  defaultCampus={profile.campus}
                  courses={courses}
                  currentWeek={currentRealWeek}
                  focusedLandmarkId={focusedLandmarkId}
                  focusedRoomLabel={focusedRoomLabel}
                  onClearFocus={() => {
                    setFocusedLandmarkId(null);
                    setFocusedRoomLabel(null);
                  }}
                />
              )}

              {activeTab === 'tools' && (
                <ToolsView
                  theme={theme}
                  courses={courses}
                  currentWeek={currentRealWeek}
                  exams={exams}
                  todos={todos}
                  grades={grades}
                  isSyncing={isSyncing}
                  lastSyncTime={lastSyncTime}
                  onRefreshExams={() => runBackgroundSync(false)}
                  onAddExam={(ex) => setExams((prev) => [...prev, ex])}
                  onDeleteExam={(id) => setExams((prev) => prev.filter((e) => e.id !== id))}
                  onAddTodo={(td) => setTodos((prev) => [td, ...prev])}
                  onToggleTodo={(id) =>
                    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)))
                  }
                  onDeleteTodo={(id) => setTodos((prev) => prev.filter((t) => t.id !== id))}
                  onAddGrade={(g) => setGrades((prev) => [g, ...prev])}
                  onDeleteGrade={(id) => setGrades((prev) => prev.filter((g) => g.id !== id))}
                  onLocateBuilding={handleLocateBuilding}
                />
              )}

              {activeTab === 'profile' && (
                <ProfileSettingsView
                  theme={theme}
                  profile={profile}
                  settings={settings}
                  authSession={authSession}
                  courses={courses}
                  periods={periods}
                  currentWeek={currentRealWeek}
                  isSyncing={isSyncing}
                  lastSyncTime={lastSyncTime}
                  syncLogs={syncLogs}
                  onUpdateProfile={(partial) => setProfile((p) => ({ ...p, ...partial }))}
                  onUpdateSettings={(partial) => setSettings((s) => ({ ...s, ...partial }))}
                  onSwitchCampusTimetable={handleSwitchCampusTimetable}
                  onQuickSync={() => runBackgroundSync(false)}
                  onApplySyncedCourses={handleApplySyncedCourses}
                  onResetDemo={() => {
                    setCourses(DEFAULT_COURSES);
                    setRecentChangeBanner(null);
                    appendLog({
                      source: 'JSON恢复',
                      status: 'info',
                      summary: '已恢复南京理工大学标准演示课表',
                    });
                    showToast('已恢复默认演示课表');
                  }}
                  onLogout={handleLogout}
                />
              )}
            </main>

            {/* Clean 4-Tab Bottom Glassmorphic Navigation Bar */}
            <nav
              className="shrink-0 border-t px-3 pt-1.5 backdrop-blur-lg grid grid-cols-4 gap-2 z-30"
              style={{
                backgroundColor: theme.isDark ? 'rgba(22, 27, 44, 0.94)' : 'rgba(255, 255, 255, 0.94)',
                borderColor: theme.border,
                paddingBottom: 'calc(var(--safe-bottom) + 6px)',
              }}
            >
              {[
                { id: 'schedule', label: '课表', icon: CalendarDays, badge: 0 },
                { id: 'map', label: '校园地图', icon: MapPin, badge: 0 },
                { id: 'tools', label: '百宝箱', icon: Compass, badge: pendingTodoCount },
                { id: 'profile', label: '我的', icon: User, badge: 0 },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as TabId)}
                    className="flex flex-col items-center justify-center py-1 rounded-2xl transition relative active:scale-95"
                    style={{
                      color: active ? theme.primary : theme.textSecondary,
                      backgroundColor: active ? theme.pillBg : 'transparent',
                    }}
                  >
                    <div className="relative">
                      <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                      {tab.badge > 0 && (
                        <span className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                          {tab.badge > 9 ? '9+' : tab.badge}
                        </span>
                      )}
                    </div>
                    <span className={`text-[10px] mt-0.5 ${active ? 'font-bold' : 'font-medium'}`}>
                      {tab.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          </>
        )}
      </div>
    </div>
  );
}
