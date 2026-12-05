import {
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Lock,
  Play,
  Search,
  Unlock,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { CourseCatalogueItem, DifficultyLevel } from '../../types/cbt';

interface PracticeExamsViewProps {
  courses: CourseCatalogueItem[];
  defaultDifficulty: DifficultyLevel;
  onStartExam: (params: {
    courseId: string;
    difficulty: DifficultyLevel;
    questionCount: number;
  }) => Promise<void>;
  onRequireRegistration: (course: CourseCatalogueItem) => void;
  onOpenCourseRegistration?: () => void;
  startingExam: boolean;
}

function formatAccessLabel(course: CourseCatalogueItem): string {
  if (course.accessSource === 'historical_migration') {
    return course.packageName
      ? `Unlocked · ${course.packageName} (Migrated)`
      : 'Unlocked · Previously Paid';
  }
  if (course.packageName) {
    return `Unlocked · ${course.packageName}`;
  }
  if (course.activationSource === 'admin_manual') {
    return 'Unlocked · Admin Activated';
  }
  return 'Unlocked';
}

export const PracticeExamsView: React.FC<PracticeExamsViewProps> = ({
  courses,
  defaultDifficulty,
  onStartExam,
  onRequireRegistration,
  onOpenCourseRegistration,
  startingExam,
}) => {
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(defaultDifficulty);
  const [questionCount, setQuestionCount] = useState<number>(20);
  const [search, setSearch] = useState('');
  const [accessFilter, setAccessFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [error, setError] = useState<string | null>(null);

  const unlockedCount = useMemo(
    () => courses.filter((c) => c.isRegistered).length,
    [courses]
  );

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (accessFilter === 'unlocked' && !c.isRegistered) return false;
      if (accessFilter === 'locked' && c.isRegistered) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.level.toLowerCase().includes(q) ||
        (c.packageName || '').toLowerCase().includes(q)
      );
    });
  }, [courses, accessFilter, search]);

  const handleLaunch = async (course: CourseCatalogueItem) => {
    setError(null);
    if (!course.isRegistered) {
      onRequireRegistration(course);
      return;
    }
    try {
      await onStartExam({ courseId: course.id, difficulty, questionCount });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start exam.');
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-800 shadow-sm overflow-hidden">
      <div className="bg-[#0b337a] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FileText className="w-5 h-5" />
          <div>
            <h2 className="text-lg font-extrabold tracking-tight leading-tight">
              My CBT Courses
            </h2>
            <p className="text-xs text-blue-100">
              {unlockedCount} of {courses.length} CBT courses unlocked. Register for a package to unlock locked CBTs.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
            className="rounded-lg bg-white/15 border border-white/25 px-3 py-1.5 text-xs font-bold text-white focus:outline-none"
          >
            {(['All Levels', 'Easy', 'Medium', 'Hard'] as const).map((lvl) => (
              <option key={lvl} value={lvl} className="text-slate-900">
                Difficulty: {lvl === 'Hard' ? 'Difficult' : lvl}
              </option>
            ))}
          </select>

          <select
            value={questionCount}
            onChange={(e) => setQuestionCount(Number(e.target.value))}
            className="rounded-lg bg-white/15 border border-white/25 px-3 py-1.5 text-xs font-bold text-white focus:outline-none"
          >
            {[5, 10, 20, 40, 60].map((num) => (
              <option key={num} value={num} className="text-slate-900">
                {num} Questions
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search CBT course code, title, or package..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#dce6f5] dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm min-h-[40px] focus:outline-none focus:ring-2 focus:ring-[#0a58ed]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#eff5ff] dark:bg-slate-800 shrink-0 overflow-x-auto">
            {(
              [
                { id: 'all', label: `All CBTs (${courses.length})` },
                { id: 'unlocked', label: `Unlocked (${unlockedCount})` },
                { id: 'locked', label: `Locked (${courses.length - unlockedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAccessFilter(tab.id)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap min-h-[34px] ${
                  accessFilter === tab.id
                    ? 'bg-[#0a58ed] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-4 py-3 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {filteredCourses.length === 0 ? (
          <div className="py-12 text-center space-y-2 text-sm text-slate-500 dark:text-slate-400">
            <div>No CBT courses match your current filter.</div>
            {onOpenCourseRegistration && (
              <button
                type="button"
                onClick={onOpenCourseRegistration}
                className="px-4 py-2 rounded-xl bg-[#0a58ed] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Browse Registration Packages</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredCourses.map((course) => {
              const unlocked = course.isRegistered;
              return (
                <div
                  key={course.id}
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                    unlocked
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/20 dark:bg-emerald-950/10'
                      : 'border-[#dce6f5] dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-[#0b337a] dark:text-blue-300">
                        {course.code} · {course.level}
                      </span>
                      <span className="font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        {course.questionCount} questions
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {course.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {course.description || course.examCategory}
                    </p>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                        {course.defaultDurationMinutes} mins
                      </span>
                      {unlocked ? (
                        <span className="inline-flex items-center gap-1 font-extrabold text-emerald-700 dark:text-emerald-400 text-right truncate">
                          <Unlock className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{formatAccessLabel(course)}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-bold text-slate-500 dark:text-slate-400">
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>Locked — Registration Required</span>
                        </span>
                      )}
                    </div>

                    {unlocked ? (
                      <button
                        type="button"
                        disabled={startingExam || course.questionCount === 0}
                        onClick={() => void handleLaunch(course)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[42px] transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>
                          {course.questionCount === 0 ? 'No Questions Yet' : 'Start CBT'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRequireRegistration(course)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#eff5ff] dark:bg-slate-800 hover:bg-blue-100 dark:hover:bg-slate-700 text-[#0b337a] dark:text-blue-300 border border-[#c6daf7] dark:border-slate-700 text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[42px] transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 opacity-0 hidden" />
                        <Lock className="w-3.5 h-3.5" />
                        <span>Unlock via Course Registration</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
