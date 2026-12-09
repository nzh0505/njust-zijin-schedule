export type ThemeId = 'zijin' | 'eryuelan' | 'shuishan' | 'midnight';

export type TabId = 'schedule' | 'map' | 'tools' | 'profile';

export type CampusId = 'xiaolingwei' | 'jiangyin';

export interface PeriodTime {
  period: number;
  label?: string; // e.g. "午" for noon slot (period 13)
  start: string;  // "08:00"
  end: string;    // "08:45"
  section: 'morning' | 'noon' | 'afternoon' | 'evening';
}

export interface Course {
  id: string;
  name: string;
  teacher: string;
  location: string;      // e.g. "四工 B204"
  buildingId?: string;   // maps to CampusLandmark.id
  dayOfWeek: number;     // 1 (Mon) .. 7 (Sun)
  startPeriod: number;   // 1 .. 12
  endPeriod: number;     // 1 .. 12
  weeks: number[];       // e.g. [1,2,3,...16]
  credit: number;
  courseCode?: string;
  colorIndex: number;    // 0..11
  note?: string;
  updatedTag?: 'new' | 'changed' | 'room-changed';
  updatedMessage?: string;
}

export interface ExamItem {
  id: string;
  courseName: string;
  date: string;          // YYYY-MM-DD
  startTime: string;     // HH:mm
  endTime: string;
  location: string;
  seat?: string;
  type: '期末考试' | '期中考试' | '上机考核' | '实验答辩';
  note?: string;
}

export interface TodoItem {
  id: string;
  title: string;
  courseName: string;
  dueDate: string;       // YYYY-MM-DD
  priority: 'high' | 'medium' | 'low';
  completed: boolean;
}

export interface GradeItem {
  id: string;
  courseName: string;
  term: string;
  credit: number;
  score: number;         // 0..100 numeric equivalent for GPA
  scoreLabel?: string;   // optional original label like "良+", "优"
  category: '必修' | '选修' | '实践';
}

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  source: '教务WebView' | '自动轮询检查' | 'HTML源码导入' | '模拟调课推送' | 'JSON恢复';
  status: 'success' | 'changed' | 'info' | 'error';
  summary: string;
  details?: string[];
}

export interface AuthSession {
  loggedIn: boolean;
  studentId: string;
  authMode: 'njust-direct' | 'webview' | 'demo' | 'custom-backend';
  loginAt: string;
  rememberMe: boolean;
}

export interface StudentProfile {
  name: string;
  studentId: string;
  college: string;
  major: string;
  campus: CampusId;
  termName: string;
  termStartDate: string; // Monday of Week 1, YYYY-MM-DD
  totalWeeks: number;
}

export interface AppSettings {
  theme: ThemeId;
  showWeekend: boolean;
  showNonCurrentWeek: boolean;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  reminderEnabled: boolean;
  reminderMinutesBefore: number;
  compactMode: boolean;
}

export type LandmarkCategory = 'teaching' | 'landmark' | 'canteen' | 'dorm_sport' | 'gate';

export interface CampusLandmark {
  id: string;
  name: string;
  shortName: string;
  aliases: string[];     // e.g. ["四工", "第四教学楼", "4工"]
  category: LandmarkCategory;
  campus: CampusId;
  x: number;             // SVG map coord 0..1000
  y: number;             // SVG map coord 0..800
  lat: number;           // WGS84/GCJ02 approximate
  lng: number;
  description: string;
  tips: string;
  floors?: string;
  openHours?: string;
}
