import { Course, ExamItem, GradeItem, PeriodTime } from '../types';
import { matchLandmarkByLocation } from '../data/campusMapData';

export function getDayOfWeekMon1(date: Date = new Date()): number {
  const d = date.getDay();
  return d === 0 ? 7 : d;
}

export function getCurrentWeekNumber(termStartDateStr: string, totalWeeks = 20, now = new Date()): number {
  const start = new Date(`${termStartDateStr}T00:00:00`);
  if (Number.isNaN(start.getTime())) return 1;
  const diffDays = Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  const week = Math.floor(diffDays / 7) + 1;
  return Math.max(1, Math.min(totalWeeks, week));
}

export function getWeekDates(termStartDateStr: string, weekNumber: number): Date[] {
  const start = new Date(`${termStartDateStr}T00:00:00`);
  const monday = new Date(start.getTime() + (weekNumber - 1) * 7 * 86400000);
  return Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86400000));
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function formatMinutesDiff(mins: number): string {
  if (mins <= 0) return '即将开始';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}小时${m}分钟`;
  if (h > 0) return `${h}小时`;
  return `${m}分钟`;
}

export interface PeriodLayoutMetrics {
  topOfPeriod: (period: number) => number;
  bottomOfPeriod: (period: number) => number;
  heightOfPeriod: (period: number) => number;
  totalHeight: number;
  sectionBreaks: { afterPeriod: number; y: number; label: string }[];
}

export function buildPeriodLayout(
  periods: PeriodTime[],
  rowHeight: number,
  sectionGap = 16
): PeriodLayoutMetrics {
  const tops = new Map<number, number>();
  const heights = new Map<number, number>();
  const sectionBreaks: { afterPeriod: number; y: number; label: string }[] = [];
  let cursorY = 0;

  periods.forEach((p, idx) => {
    const h = p.section === 'noon' ? Math.round(rowHeight * 0.82) : rowHeight;
    tops.set(p.period, cursorY);
    heights.set(p.period, h);
    cursorY += h;
    const next = periods[idx + 1];
    if (next && p.section === 'afternoon' && next.section === 'evening') {
      sectionBreaks.push({
        afterPeriod: p.period,
        y: cursorY,
        label: `晚间 · ${p.end} - ${next.start}`,
      });
      cursorY += sectionGap;
    }
  });

  return {
    topOfPeriod: (period: number) => tops.get(period) ?? (period - 1) * rowHeight,
    heightOfPeriod: (period: number) => heights.get(period) ?? rowHeight,
    bottomOfPeriod: (period: number) =>
      (tops.get(period) ?? (period - 1) * rowHeight) + (heights.get(period) ?? rowHeight),
    totalHeight: cursorY,
    sectionBreaks,
  };
}

export interface LiveTimeLinePosition {
  y: number;
  timeText: string;
  phase: 'before' | 'in-class' | 'break' | 'after';
  activePeriod?: number;
}

export function computeLiveTimeLinePosition(
  periods: PeriodTime[],
  layout: PeriodLayoutMetrics,
  _rowHeight: number,
  now: Date = new Date()
): LiveTimeLinePosition {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const timeText = `${hh}:${mm}`;
  const nowMin = now.getHours() * 60 + now.getMinutes();

  if (!periods.length) {
    return { y: 0, timeText, phase: 'before' };
  }

  const firstStart = parseTimeToMinutes(periods[0].start);
  if (nowMin < firstStart) {
    return { y: 2, timeText, phase: 'before' };
  }

  for (let i = 0; i < periods.length; i++) {
    const p = periods[i];
    const sMin = parseTimeToMinutes(p.start);
    const eMin = parseTimeToMinutes(p.end);

    if (nowMin >= sMin && nowMin <= eMin) {
      const ratio = (nowMin - sMin) / Math.max(1, eMin - sMin);
      return {
        y: layout.topOfPeriod(p.period) + ratio * layout.heightOfPeriod(p.period),
        timeText,
        phase: 'in-class',
        activePeriod: p.period,
      };
    }

    const next = periods[i + 1];
    if (next) {
      const nextStart = parseTimeToMinutes(next.start);
      if (nowMin > eMin && nowMin < nextStart) {
        const yStart = layout.bottomOfPeriod(p.period);
        const yEnd = layout.topOfPeriod(next.period);
        const ratio = (nowMin - eMin) / Math.max(1, nextStart - eMin);
        const y = yEnd > yStart ? yStart + ratio * (yEnd - yStart) : yStart;
        return { y, timeText, phase: 'break' };
      }
    }
  }

  return { y: layout.totalHeight - 2, timeText, phase: 'after' };
}

export interface LiveClassStatus {
  state: 'ongoing' | 'upcoming' | 'finished' | 'free';
  course?: Course;
  progressPercent: number;
  label: string;
  subLabel: string;
  remainingMinutes?: number;
}

export function computeLiveClassStatus(
  courses: Course[],
  periods: PeriodTime[],
  currentWeek: number,
  now: Date = new Date()
): LiveClassStatus {
  const today = getDayOfWeekMon1(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const todayCourses = courses
    .filter((c) => c.dayOfWeek === today && c.weeks.includes(currentWeek))
    .sort((a, b) => {
      const sa = parseTimeToMinutes(periods.find((p) => p.period === a.startPeriod)?.start || '08:00');
      const sb = parseTimeToMinutes(periods.find((p) => p.period === b.startPeriod)?.start || '08:00');
      return sa - sb;
    });

  if (todayCourses.length === 0) {
    return {
      state: 'free',
      progressPercent: 100,
      label: '今日无课 · 自由安排',
      subLabel: '去图书馆刷题、二月兰散步或提前完成待办作业吧',
    };
  }

  for (const c of todayCourses) {
    const startSlot = periods.find((p) => p.period === c.startPeriod);
    const endSlot = periods.find((p) => p.period === c.endPeriod);
    if (!startSlot || !endSlot) continue;

    const sMin = parseTimeToMinutes(startSlot.start);
    const eMin = parseTimeToMinutes(endSlot.end);

    if (nowMinutes >= sMin && nowMinutes <= eMin) {
      const pct = Math.min(100, Math.max(0, Math.round(((nowMinutes - sMin) / Math.max(1, eMin - sMin)) * 100)));
      return {
        state: 'ongoing',
        course: c,
        progressPercent: pct,
        label: `正在上课 · ${c.name}`,
        subLabel: `${c.location} · 距离下课还有 ${formatMinutesDiff(eMin - nowMinutes)}`,
        remainingMinutes: eMin - nowMinutes,
      };
    }

    if (nowMinutes < sMin) {
      const wait = sMin - nowMinutes;
      return {
        state: 'upcoming',
        course: c,
        progressPercent: Math.max(8, Math.min(92, Math.round(100 - Math.min(wait, 180) / 1.8))),
        label: `下节课 · ${c.name}`,
        subLabel: `${startSlot.start} @ ${c.location} · 还有 ${formatMinutesDiff(wait)}`,
        remainingMinutes: wait,
      };
    }
  }

  return {
    state: 'finished',
    progressPercent: 100,
    label: '今日课程已全部结束',
    subLabel: `今天共完成了 ${todayCourses.length} 节课程，辛苦啦！`,
  };
}

export function formatWeeksSummary(weeks: number[]): string {
  if (!weeks.length) return '无周次';
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const allOdd = sorted.length >= 3 && sorted.every((w) => w % 2 === 1);
  const allEven = sorted.length >= 3 && sorted.every((w) => w % 2 === 0);

  if (allOdd) {
    const contiguousOdd = sorted.every((w, idx) => idx === 0 || w === sorted[idx - 1] + 2);
    if (contiguousOdd) return `${sorted[0]}-${sorted[sorted.length - 1]}周(单)`;
  }
  if (allEven) {
    const contiguousEven = sorted.every((w, idx) => idx === 0 || w === sorted[idx - 1] + 2);
    if (contiguousEven) return `${sorted[0]}-${sorted[sorted.length - 1]}周(双)`;
  }

  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return `${ranges.join(',')}周`;
}

export function parseWeekString(weekStr: string): number[] {
  const result = new Set<number>();
  const cleaned = weekStr.replace(/周/g, '').replace(/（/g, '(').replace(/）/g, ')');
  const isOdd = cleaned.includes('单');
  const isEven = cleaned.includes('双');
  const stripped = cleaned.replace(/\(.*?\)/g, '').replace(/[单双]/g, '');

  for (const part of stripped.split(/[,，、\s]+/)) {
    if (!part) continue;
    if (part.includes('-')) {
      const [a, b] = part.split('-').map((n) => parseInt(n, 10));
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        for (let w = Math.max(1, a); w <= Math.min(25, b); w++) {
          if (isOdd && w % 2 === 0) continue;
          if (isEven && w % 2 === 1) continue;
          result.add(w);
        }
      }
    } else {
      const w = parseInt(part, 10);
      if (!Number.isNaN(w) && w >= 1 && w <= 25) {
        result.add(w);
      }
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

/**
 * Parses NJUST Qiangzhi Academic System (强智教务系统 bkjw.njust.edu.cn / xskb_list.do)
 * HTML table (`#kbtable` or `table`) into structured Course[] objects.
 */
export function parseNjustQiangzhiHtml(html: string): { courses: Course[]; warnings: string[] } {
  const warnings: string[] = [];
  const courses: Course[] = [];
  const colorMap = new Map<string, number>();
  let nextColor = 0;

  const getColor = (name: string) => {
    if (!colorMap.has(name)) {
      colorMap.set(name, nextColor % 10);
      nextColor++;
    }
    return colorMap.get(name)!;
  };

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const table = doc.querySelector('#kbtable') || doc.querySelector('table');

    if (!table) {
      warnings.push('未在源码中找到标准教务课表 <table> 结构。');
      return { courses, warnings };
    }

    const rows = Array.from(table.querySelectorAll('tr')).slice(1); // skip header row
    // Official NJUST Qiangzhi #kbtable 6-row mapping:
    // Row 0: 第一大节 (1-3, 08:00-10:25)
    // Row 1: 第二大节 (4-5, 10:40-12:15)
    // Row 2: 第三大节 (6-7, 14:00-15:35)
    // Row 3: 第四大节 (8-9, 15:50-17:25)
    // Row 4: 第五大节 (10-12, 19:00-21:25)
    // Row 5: 中午 (13, 12:30-13:50)
    const defaultRowSlotMap: [number, number][] = [
      [1, 3],
      [4, 5],
      [6, 7],
      [8, 9],
      [10, 12],
      [13, 13],
    ];

    rows.forEach((tr, rowIdx) => {
      const thText = (tr.querySelector('th')?.textContent || '').replace(/\s+/g, '');
      if (thText.includes('备注')) return;

      const cells = Array.from(tr.querySelectorAll('td'));
      if (cells.length < 7) return;
      // Qiangzhi row has 1 <th> + 7 <td> (Mon-Sun), or 8 <td>
      const dayCells = cells.length >= 8 ? cells.slice(1, 8) : cells.slice(0, 7);
      const [fallbackStart, fallbackEnd] = defaultRowSlotMap[rowIdx] || [rowIdx * 2 + 1, rowIdx * 2 + 2];

      dayCells.forEach((td, dayIdx) => {
        const contentDiv = td.querySelector('.kbcontent') || td.querySelector('.kbcontent1') || td;
        const rawHtml = contentDiv.innerHTML || '';
        const textCheck = (contentDiv.textContent || '').replace(/\s+/g, '');
        if (!textCheck || textCheck === ' ' || textCheck === '\u00a0') return;

        // Split multiple courses in the same cell separated by `---------------------` or `<hr>`
        const blocks = rawHtml
          .split(/-{5,}|<hr\s*\/?>/i)
          .map((b) => b.trim())
          .filter(Boolean);

        blocks.forEach((blockHtml, bIdx) => {
          const temp = doc.createElement('div');
          temp.innerHTML = blockHtml.replace(/<br\s*\/?>/gi, '\n');

          const teacherEl = temp.querySelector('[title*="老师"], [title*="教师"]');
          const weekEl = temp.querySelector('[title*="周次"]');
          const roomEl = temp.querySelector('[title*="教室"]');

          const lines = (temp.textContent || '')
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);

          if (lines.length === 0) return;

          const name = lines[0].replace(/^\[[^\]]+\]/, '').trim();
          const teacher = teacherEl?.textContent?.trim() || lines[1] || '任课教师';
          const weekRaw =
            weekEl?.textContent?.trim() ||
            lines.find((l) => /\d+.*周/.test(l)) ||
            '1-16(周)';
          const location =
            roomEl?.textContent?.trim() ||
            lines.find((l) => /(工|楼|馆|中心|机房|操场|室|\d{3})/.test(l) && l !== weekRaw && l !== name) ||
            '待定教室';

          // Extract period range if present like [01-02节] or [03-05节]
          let startPeriod = fallbackStart;
          let endPeriod = fallbackEnd;
          const periodMatch = weekRaw.match(/\[(\d+)(?:-(\d+))?节?\]/);
          if (periodMatch) {
            startPeriod = Math.max(1, Math.min(12, parseInt(periodMatch[1], 10)));
            endPeriod = periodMatch[2]
              ? Math.max(startPeriod, Math.min(12, parseInt(periodMatch[2], 10)))
              : startPeriod;
          }

          const weeks = parseWeekString(weekRaw.replace(/\[.*?\]/g, ''));
          const matchedLandmark = matchLandmarkByLocation(location);

          courses.push({
            id: `qz-${dayIdx + 1}-${startPeriod}-${rowIdx}-${bIdx}-${name.slice(0, 6)}`,
            name,
            teacher,
            location,
            buildingId: matchedLandmark?.id,
            dayOfWeek: dayIdx + 1,
            startPeriod,
            endPeriod,
            weeks: weeks.length ? weeks : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
            credit: 2.0,
            colorIndex: getColor(name),
          });
        });
      });
    });

    if (courses.length === 0) {
      warnings.push('已找到表格但未解析出有效课程条目，请确认粘贴的是完整的“个人课表”HTML 页面。');
    }
  } catch (err) {
    warnings.push(`HTML 解析异常: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { courses, warnings };
}

export interface DiffResult {
  mergedCourses: Course[];
  added: Course[];
  removed: Course[];
  changed: { before: Course; after: Course; reason: string }[];
  hasChanges: boolean;
}

export function diffCourses(oldCourses: Course[], incomingCourses: Course[]): DiffResult {
  const added: Course[] = [];
  const removed: Course[] = [];
  const changed: { before: Course; after: Course; reason: string }[] = [];

  const keyOf = (c: Course) => `${c.name}__${c.dayOfWeek}__${c.startPeriod}`;
  const oldMap = new Map<string, Course>();
  oldCourses.forEach((c) => oldMap.set(keyOf(c), c));

  const incomingKeys = new Set<string>();
  const mergedCourses: Course[] = [];

  for (const inc of incomingCourses) {
    const k = keyOf(inc);
    incomingKeys.add(k);
    const prev = oldMap.get(k);

    if (!prev) {
      // Check if moved from another slot with same course name & teacher
      const movedPrev = oldCourses.find(
        (o) =>
          o.name === inc.name &&
          o.teacher === inc.teacher &&
          !incomingCourses.some((x) => keyOf(x) === keyOf(o))
      );

      if (movedPrev) {
        const reason = `时间调整：周${movedPrev.dayOfWeek} 第${movedPrev.startPeriod}-${movedPrev.endPeriod}节 → 周${inc.dayOfWeek} 第${inc.startPeriod}-${inc.endPeriod}节`;
        changed.push({ before: movedPrev, after: inc, reason });
        mergedCourses.push({
          ...inc,
          note: movedPrev.note,
          updatedTag: 'changed',
          updatedMessage: reason,
        });
      } else {
        added.push(inc);
        mergedCourses.push({
          ...inc,
          updatedTag: 'new',
          updatedMessage: '教务同步新增课程',
        });
      }
    } else {
      const diffs: string[] = [];
      if (prev.location !== inc.location) {
        diffs.push(`教室变更：${prev.location} → ${inc.location}`);
      }
      if (prev.teacher !== inc.teacher) {
        diffs.push(`教师变更：${prev.teacher} → ${inc.teacher}`);
      }
      if (prev.endPeriod !== inc.endPeriod) {
        diffs.push(`节次变更：${prev.startPeriod}-${prev.endPeriod}节 → ${inc.startPeriod}-${inc.endPeriod}节`);
      }
      if (prev.weeks.join(',') !== inc.weeks.join(',')) {
        diffs.push(`周次变更：${formatWeeksSummary(prev.weeks)} → ${formatWeeksSummary(inc.weeks)}`);
      }

      if (diffs.length > 0) {
        const reason = diffs.join('；');
        changed.push({ before: prev, after: inc, reason });
        mergedCourses.push({
          ...inc,
          id: prev.id,
          colorIndex: prev.colorIndex,
          note: prev.note,
          updatedTag: prev.location !== inc.location ? 'room-changed' : 'changed',
          updatedMessage: reason,
        });
      } else {
        mergedCourses.push({
          ...inc,
          id: prev.id,
          colorIndex: prev.colorIndex,
          note: prev.note,
          updatedTag: undefined,
          updatedMessage: undefined,
        });
      }
    }
  }

  for (const old of oldCourses) {
    const k = keyOf(old);
    if (!incomingKeys.has(k) && !changed.some((ch) => ch.before.id === old.id)) {
      removed.push(old);
    }
  }

  return {
    mergedCourses,
    added,
    removed,
    changed,
    hasChanges: added.length > 0 || removed.length > 0 || changed.length > 0,
  };
}

export function migrateLegacyNjustCourses(courses: Course[]): Course[] {
  const rowMap: Record<number, [number, number]> = {
    0: [1, 3],
    1: [4, 5],
    2: [6, 7],
    3: [8, 9],
    4: [10, 12],
    5: [13, 13],
  };
  return courses.map((c) => {
    // Legacy parser IDs have format: qz-{day}-{start}-{rowIdx}-{bIdx}-{name}
    const m = c.id.match(/^qz-\d+-\d+-(\d+)-/);
    if (!m) return c;
    const rowIdx = parseInt(m[1], 10);
    const target = rowMap[rowIdx];
    if (!target) return c;
    return { ...c, startPeriod: target[0], endPeriod: target[1] };
  });
}

export function scoreToNjustGpa(score: number): number {
  if (score >= 90) return 4.0;
  if (score >= 85) return 3.7;
  if (score >= 82) return 3.3;
  if (score >= 78) return 3.0;
  if (score >= 75) return 2.7;
  if (score >= 72) return 2.3;
  if (score >= 68) return 2.0;
  if (score >= 64) return 1.5;
  if (score >= 60) return 1.0;
  return 0.0;
}

/**
 * Parses NJUST Qiangzhi Exam Schedule HTML (`xsks/xsksap_list`)
 * Columns: 序号 | 考试场次 | 课程编号 | 课程名称 | 考试时间 | 考场 | 座位号
 */
export function parseNjustExamsHtml(html: string): ExamItem[] {
  const exams: ExamItem[] = [];
  if (!html) return exams;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const tables = Array.from(doc.querySelectorAll('table'));
    const targetTable =
      tables.find((t) => (t.textContent || '').includes('考试时间') || (t.textContent || '').includes('考场')) ||
      tables[tables.length - 1];
    if (!targetTable) return exams;

    let idxName = 3;
    let idxTime = 4;
    let idxRoom = 5;
    let idxSeat = 6;

    const headerCells = Array.from(targetTable.querySelectorAll('tr th')).map((th) =>
      (th.textContent || '').replace(/\s+/g, '').trim()
    );
    if (headerCells.length >= 6) {
      const fName = headerCells.findIndex((h) => h.includes('课程名称'));
      const fTime = headerCells.findIndex((h) => h.includes('考试时间'));
      const fRoom = headerCells.findIndex((h) => h.includes('考场'));
      const fSeat = headerCells.findIndex((h) => h.includes('座位'));
      if (fName >= 0) idxName = fName;
      if (fTime >= 0) idxTime = fTime;
      if (fRoom >= 0) idxRoom = fRoom;
      if (fSeat >= 0) idxSeat = fSeat;
    }

    const rows = Array.from(targetTable.querySelectorAll('tr'));
    rows.forEach((tr, idx) => {
      const tds = Array.from(tr.querySelectorAll('td')).map((td) =>
        (td.textContent || '').replace(/\s+/g, ' ').trim()
      );
      if (tds.length < 6) return;
      const courseName = tds[idxName] || '';
      const timeStr = tds[idxTime] || ''; // e.g. "2026-12-27 08:30~10:30"
      const location = tds[idxRoom] || '待公布';
      const seat = tds[idxSeat] || undefined;
      if (!courseName || courseName === '课程名称' || courseName.includes('未查询到')) return;

      const m = timeStr.match(/(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})\s*[~～\-—至]\s*(\d{1,2}:\d{2})/);
      const padClock = (t: string) => {
        const [h, min] = t.split(':');
        return `${h.padStart(2, '0')}:${min}`;
      };
      exams.push({
        id: `real-ex-${idx}-${courseName}`,
        courseName,
        date: m ? m[1] : timeStr.slice(0, 10) || '待定',
        startTime: m ? padClock(m[2]) : '08:30',
        endTime: m ? padClock(m[3]) : '10:30',
        location,
        seat: seat ? (seat.endsWith('号') ? seat : `${seat}号`) : undefined,
        type: '期末考试',
      });
    });
  } catch {
    // ignore parse failure
  }
  return exams;
}

function parseGradeScore(raw: string): { score: number; scoreLabel?: string } {
  const cleaned = raw.trim();
  const num = parseFloat(cleaned);
  if (!Number.isNaN(num)) {
    return { score: Math.max(0, Math.min(100, num)) };
  }
  const map: Record<string, number> = {
    '优+': 98,
    '优': 95,
    '优秀': 95,
    '优-': 91,
    '良+': 88,
    '良': 85,
    '良好': 85,
    '良-': 82,
    '中+': 78,
    '中': 75,
    '中等': 75,
    '中-': 72,
    '及格': 65,
    '合格': 75,
    '通过': 75,
    '不及格': 0,
    '不合格': 0,
  };
  return { score: map[cleaned] ?? 75, scoreLabel: cleaned };
}

/**
 * Parses NJUST Qiangzhi Grades HTML (`kscj/cjcx_list`)
 * Columns: 序号 | 开课学期 | 课程编号 | 课程名称 | 成绩 | 成绩标识 | 学分 | 总学时 | 考核方式 | 课程属性 | 课程性质
 */
export function parseNjustGradesHtml(html: string): GradeItem[] {
  const grades: GradeItem[] = [];
  if (!html) return grades;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const tables = Array.from(doc.querySelectorAll('table'));
    const targetTable =
      tables.find((t) => (t.textContent || '').includes('开课学期') && (t.textContent || '').includes('学分')) ||
      tables[tables.length - 1];
    if (!targetTable) return grades;

    let idxTerm = 1;
    let idxName = 3;
    let idxScore = 4;
    let idxCredit = 6;
    let idxAttr = 9;

    const headerCells = Array.from(targetTable.querySelectorAll('tr th')).map((th) =>
      (th.textContent || '').replace(/\s+/g, '').trim()
    );
    if (headerCells.length >= 7) {
      const fTerm = headerCells.findIndex((h) => h.includes('开课学期'));
      const fName = headerCells.findIndex((h) => h.includes('课程名称'));
      const fScore = headerCells.findIndex((h) => h === '成绩' || h === '总成绩');
      const fCredit = headerCells.findIndex((h) => h.includes('学分'));
      const fAttr = headerCells.findIndex((h) => h.includes('课程属性'));
      if (fTerm >= 0) idxTerm = fTerm;
      if (fName >= 0) idxName = fName;
      if (fScore >= 0) idxScore = fScore;
      if (fCredit >= 0) idxCredit = fCredit;
      if (fAttr >= 0) idxAttr = fAttr;
    }

    const rows = Array.from(targetTable.querySelectorAll('tr'));
    rows.forEach((tr, idx) => {
      const tds = Array.from(tr.querySelectorAll('td')).map((td) =>
        (td.textContent || '').replace(/\s+/g, ' ').trim()
      );
      if (tds.length < 7) return;
      const term = tds[idxTerm] || '';
      const courseName = tds[idxName] || '';
      const rawScore = tds[idxScore] || '';
      const credit = parseFloat(tds[idxCredit] || '');
      const attr = tds[idxAttr] || '';
      if (!courseName || courseName === '课程名称' || !rawScore || Number.isNaN(credit)) return;

      const { score, scoreLabel } = parseGradeScore(rawScore);
      const category: GradeItem['category'] = attr.includes('选')
        ? '选修'
        : attr.includes('实践') || attr.includes('实验')
          ? '实践'
          : '必修';

      grades.push({
        id: `real-g-${idx}-${term}-${courseName}`,
        courseName,
        term,
        credit,
        score,
        scoreLabel,
        category,
      });
    });

    // Sort newest semester first so newly published grades appear right at the top
    grades.sort((a, b) => b.term.localeCompare(a.term));
  } catch {
    // ignore parse failure
  }
  return grades;
}

export function calculateGpaStats(grades: GradeItem[]) {
  const totalCredits = grades.reduce((sum, g) => sum + g.credit, 0);
  if (totalCredits === 0) {
    return { weightedGpa: 0, weightedScore: 0, totalCredits: 0 };
  }
  const gpaPoints = grades.reduce((sum, g) => sum + scoreToNjustGpa(g.score) * g.credit, 0);
  const scorePoints = grades.reduce((sum, g) => sum + g.score * g.credit, 0);
  return {
    weightedGpa: Number((gpaPoints / totalCredits).toFixed(3)),
    weightedScore: Number((scorePoints / totalCredits).toFixed(2)),
    totalCredits: Number(totalCredits.toFixed(1)),
  };
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toIcsDateTime(date: Date, hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}T${pad2(h || 0)}${pad2(m || 0)}00`;
}

export function exportCoursesToIcs(
  courses: Course[],
  periods: PeriodTime[],
  termStartDateStr: string,
  termName: string
): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NJUST Zijin Schedule//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:南理工课表 ${termName}`,
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];

  const startBase = new Date(`${termStartDateStr}T00:00:00`);
  const stamp = toIcsDateTime(new Date(), '00:00');

  courses.forEach((course) => {
    const startSlot = periods.find((p) => p.period === course.startPeriod);
    const endSlot = periods.find((p) => p.period === course.endPeriod);
    if (!startSlot || !endSlot) return;

    course.weeks.forEach((week) => {
      const dayOffset = (week - 1) * 7 + (course.dayOfWeek - 1);
      const classDate = new Date(startBase.getTime() + dayOffset * 86400000);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${course.id}-w${week}@zijin.njust.edu.cn`);
      lines.push(`DTSTAMP:${stamp}`);
      lines.push(`DTSTART;TZID=Asia/Shanghai:${toIcsDateTime(classDate, startSlot.start)}`);
      lines.push(`DTEND;TZID=Asia/Shanghai:${toIcsDateTime(classDate, endSlot.end)}`);
      lines.push(`SUMMARY:${course.name}`);
      lines.push(`LOCATION:${course.location}`);
      lines.push(
        `DESCRIPTION:授课教师: ${course.teacher}\\n第${week}周 第${course.startPeriod}-${course.endPeriod}节${course.note ? `\\n备注: ${course.note}` : ''}`
      );
      lines.push('END:VEVENT');
    });
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
