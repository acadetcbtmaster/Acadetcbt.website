import type {
  AccountStatus,
  ActiveExamQuestion,
  ActiveExamSession,
  ActivitySummary,
  AdminBankTransferApprovePayload,
  AdminBankTransferApproveResponse,
  AdminCourseItem,
  AdminEmailStatusOverview,
  AdminMaterialSalesReport,
  AdminNotificationCenterOverview,
  AdminNotificationRecord,
  AdminOverview,
  AdminPaymentRecord,
  AdminPaymentVerificationLog,
  AdminQuestionItem,
  AdminRegistrationItem,
  AdminRegistrationReportsResponse,
  AdminScheduledNotificationJob,
  AdminStudentProfile,
  AdminTutorialScheduleItem,
  AiSettingsSummary,
  AnnouncementItem,
  CourseCatalogueItem,
  CourseForceDeleteResult,
  CourseMergePreviewResult,
  CourseMergeResult,
  DeleteMergedSuspendedStudentsResult,
  DeleteMigrationBatchResult,
  DeletePackageRegistrationResult,
  DeleteStudentMigrationRecordsResult,
  DifficultyLevel,
  DuplicateOverlapCourse,
  EditStudentMigrationResponse,
  FcmSettingsSummary,
  FounderProfileData,
  GradedExamQuestion,
  Gst111ActivationHistoryItem,
  Gst111StudentsResponse,
  MaterialCategory,
  MaterialPaymentInitResponse,
  MaterialPublicationStatus,
  MigrationGrantResponse,
  MigrationMatchMode,
  MigrationPreviewResponse,
  NotificationCategoryKey,
  NotificationPriority,
  NotificationType,
  OptionLetter,
  PackageDeletePreview,
  PackageDeleteResult,
  PackageStatus,
  PaymentBackupRestoreMode,
  PaymentBackupRestoreResult,
  PaymentBackupSummary,
  PaymentInitializeResponse,
  PaymentReceiptData,
  PaymentResetPreview,
  PaymentStatus,
  PaymentVerificationResult,
  PaymentVerifyOutcome,
  PendingAlarmItem,
  PublicReceiptVerificationResponse,
  PublicSiteDataResponse,
  PublicationStatus,
  PushConfigSummary,
  QuestionDifficulty,
  QuestionImageItem,
  QuestionPublicationStatus,
  QuestionStatsResponse,
  RegisteredCourseItem,
  RegisteredPushDeviceItem,
  RegistrationPackageAdminItem,
  ResultsOverview,
  RewardChallengeAdminOverview,
  RewardChallengeAdminParticipantItem,
  RewardChallengeAdminQuestion,
  RewardChallengeAdminWinnerPayment,
  RewardChallengeAiDraftQuestion,
  RewardChallengeAttemptPayload,
  RewardChallengeBankDetailsData,
  RewardChallengeLeaderboardResponse,
  RewardChallengePaymentData,
  RewardChallengeSelectionMode,
  RewardChallengeStudentHistoryItem,
  RewardChallengeSummary,
  RewardChallengeWinnerPublic,
  SafeUser,
  SiteBrandingData,
  StudentMaterialPurchaseItem,
  StudentMergeAfterAction,
  StudentMergePreviewResult,
  StudentMergeResult,
  StudentMigrationEditDetail,
  StudentMigrationLogItem,
  StudentNotificationItem,
  StudentNotificationPreferences,
  StudentPaymentRecord,
  StudentRegistrationPackageItem,
  StudentRegistrationsResponse,
  StudyMaterialCourseSummary,
  StudyMaterialItem,
  SuperAdminStudentCredentialMatch,
  MergeMigrationPreviewResponse,
  MergeMigrationExecuteResponse,
  UserPreferences,
} from '../types/cbt';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly data?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code?: string,
    data?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

const SESSION_TOKEN_KEY = 'acadet_session_token';

function readInitialToken(): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(SESSION_TOKEN_KEY) : null;
  } catch {
    return null;
  }
}

let inMemoryAuthToken: string | null = readInitialToken();

export function setClientAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
  try {
    if (typeof window !== 'undefined') {
      if (token) {
        window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
      } else {
        window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
      }
    }
  } catch {
    // Ignore restricted sessionStorage
  }
}

export function getClientAuthToken(): string | null {
  return inMemoryAuthToken;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (!isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && !path.includes('/api/auth/login') && !path.includes('/api/auth/register')) {
    setClientAuthToken(null);
  }

  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!response.ok) {
    const message =
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : typeof parsed.message === 'string' && parsed.message
          ? parsed.message
          : `Request failed with status ${response.status}`;
    const code = typeof parsed.code === 'string' ? parsed.code : undefined;

    if (
      response.status === 403 &&
      code === 'ACCOUNT_SUSPENDED' &&
      !path.includes('/api/auth/login')
    ) {
      setClientAuthToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('acadet:account-suspended', { detail: { message } })
        );
      }
    }

    throw new ApiError(message, response.status, code, parsed);
  }

  return parsed as T;
}

export const api = {
  health: () =>
    request<{
      status: string;
      database: { configured: boolean; connected: boolean; error?: string };
      objectStorage: { configured: boolean };
      paystack: { configured: boolean };
      email?: { configured: boolean };
    }>('/api/health'),

  public: {
    getSiteData: () => request<PublicSiteDataResponse>('/api/public/site-data'),
    verifyReceipt: (receiptNumberOrRef: string, token?: string | null) => {
      const sp = new URLSearchParams();
      if (receiptNumberOrRef.trim()) sp.set('r', receiptNumberOrRef.trim());
      if (token && token.trim()) sp.set('t', token.trim());
      return request<PublicReceiptVerificationResponse>(
        `/api/public/receipts/verify?${sp.toString()}`
      );
    },
  },

  auth: {
    register: async (payload: {
      fullName: string;
      email: string;
      username: string;
      password: string;
      examTarget?: string;
    }) => {
      const data = await request<{
        token: string;
        user: SafeUser;
        verificationEmailSent?: boolean;
        verificationNotice?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setClientAuthToken(data.token);
      return data;
    },

    login: async (payload: { identifier: string; password: string }) => {
      const data = await request<{ token: string; user: SafeUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setClientAuthToken(data.token);
      return data;
    },

    logout: async () => {
      try {
        await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
      } finally {
        setClientAuthToken(null);
      }
    },

    me: () => request<{ user: SafeUser }>('/api/auth/me'),

    updateProfile: (payload: {
      fullName?: string;
      examTarget?: string;
      whatsappNumber?: string;
    }) =>
      request<{ user: SafeUser }>('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),

    updatePreferences: (payload: Partial<UserPreferences>) =>
      request<{ user: SafeUser }>('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),

    forgotPassword: (email: string) =>
      request<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),

    validateResetToken: (token: string) =>
      request<{ valid: boolean; status: string; expiresAt?: string }>(
        `/api/auth/reset-password/validate?token=${encodeURIComponent(token)}`
      ),

    resetPassword: (payload: {
      token: string;
      newPassword: string;
      confirmPassword: string;
    }) =>
      request<{ ok: boolean; message: string; confirmationEmailSent?: boolean }>(
        '/api/auth/reset-password',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),

    verifyEmail: (token: string) =>
      request<{ ok: boolean; alreadyVerified?: boolean; emailVerified?: boolean; message: string }>(
        '/api/auth/verify-email',
        {
          method: 'POST',
          body: JSON.stringify({ token }),
        }
      ),

    resendVerification: (email?: string) =>
      request<{ ok: boolean; alreadyVerified?: boolean; message: string }>(
        '/api/auth/resend-verification',
        {
          method: 'POST',
          body: JSON.stringify(email ? { email } : {}),
        }
      ),
  },

  catalog: {
    getCourses: () => request<{ courses: CourseCatalogueItem[] }>('/api/catalog/courses'),
    getMyCourses: () =>
      request<{ registeredCourses: RegisteredCourseItem[] }>('/api/catalog/my-courses'),
    getPackages: () =>
      request<{ packages: StudentRegistrationPackageItem[] }>('/api/catalog/packages'),
    getMyRegistrations: () =>
      request<StudentRegistrationsResponse>('/api/catalog/my-registrations'),
    getAnnouncements: () =>
      request<{ announcements: AnnouncementItem[] }>('/api/catalog/announcements'),
    getActivity: () => request<ActivitySummary>('/api/catalog/activity'),
  },

  payments: {
    getConfig: () =>
      request<{
        configured: boolean;
        publicKey: string | null;
        pricing?: {
          courseValue: number;
          totalAmountPayable: number;
          currency: string;
          feeAbsorbedBy: string;
        };
      }>('/api/payments/config'),

    initialize: (courseId: string, whatsappNumber: string) =>
      request<PaymentInitializeResponse>('/api/payments/initialize', {
        method: 'POST',
        body: JSON.stringify({ courseId, whatsappNumber }),
      }),

    initializePackage: (packageId: string, whatsappNumber: string) =>
      request<PaymentInitializeResponse>('/api/payments/initialize-package', {
        method: 'POST',
        body: JSON.stringify({ packageId, whatsappNumber }),
      }),

    verify: (reference: string, source: 'student_manual' | 'callback' = 'student_manual') =>
      request<PaymentVerifyOutcome>('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({ reference, source }),
      }),

    getReceipt: (paymentId: string) =>
      request<{ receipt: PaymentReceiptData }>(`/api/payments/${encodeURIComponent(paymentId)}/receipt`),

    listReceipts: (search?: string) => {
      const qs = search && search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
      return request<{ receipts: PaymentReceiptData[] }>(`/api/payments/receipts${qs}`);
    },

    getReceiptByNumber: (receiptNumber: string) =>
      request<{ receipt: PaymentReceiptData }>(
        `/api/payments/receipts/by-number/${encodeURIComponent(receiptNumber)}`
      ),

    myPayments: () => request<{ payments: StudentPaymentRecord[] }>('/api/payments/my'),
  },

  exams: {
    start: (payload: {
      courseId: string;
      difficulty: DifficultyLevel;
      questionCount: number;
      timeLimitMinutes?: number;
    }) =>
      request<{ session: ActiveExamSession; questions: ActiveExamQuestion[] }>(
        '/api/exams/start',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),

    getSession: (sessionId: string) =>
      request<{
        session: ActiveExamSession;
        questions: ActiveExamQuestion[] | GradedExamQuestion[];
      }>(`/api/exams/${sessionId}`),

    saveAnswer: (
      sessionId: string,
      payload: {
        questionOrder: number;
        selectedOption?: OptionLetter | null;
        isMarkedForReview?: boolean;
        timeSpentSeconds?: number;
      }
    ) =>
      request<{ ok: boolean }>(`/api/exams/${sessionId}/answer`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),

    submit: (
      sessionId: string,
      payload: {
        timeSpentSeconds: number;
        answers?: Array<{
          questionOrder: number;
          selectedOption: OptionLetter | null;
          isMarkedForReview?: boolean;
        }>;
      }
    ) =>
      request<{ session: ActiveExamSession; questions: GradedExamQuestion[] }>(
        `/api/exams/${sessionId}/submit`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
  },

  results: {
    list: (courseId?: string) => {
      const qs = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
      return request<ResultsOverview>(`/api/results${qs}`);
    },

    getDetail: (sessionId: string) =>
      request<{ session: ActiveExamSession; questions: GradedExamQuestion[] }>(
        `/api/results/${sessionId}`
      ),
  },

  materials: {
    list: (params?: { category?: string; courseId?: string }) => {
      const search = new URLSearchParams();
      if (params?.category && params.category !== 'All') {
        search.set('category', params.category);
      }
      if (params?.courseId) {
        search.set('courseId', params.courseId);
      }
      const qs = search.toString();
      return request<{
        courseLocked?: boolean;
        courseRegistrationRequired?: boolean;
        lockedCourse?: StudyMaterialCourseSummary | null;
        materials: StudyMaterialItem[];
        courseSummaries?: StudyMaterialCourseSummary[];
      }>(`/api/materials${qs ? `?${qs}` : ''}`);
    },

    myPurchases: () =>
      request<{ purchases: StudentMaterialPurchaseItem[] }>('/api/materials/my-purchases'),

    initializePayment: (id: string) =>
      request<MaterialPaymentInitResponse>(`/api/materials/${encodeURIComponent(id)}/pay`, {
        method: 'POST',
      }),

    verifyPayment: (
      reference: string,
      source: 'student_manual' | 'callback' = 'student_manual'
    ) =>
      request<PaymentVerifyOutcome>('/api/materials/verify-payment', {
        method: 'POST',
        body: JSON.stringify({ reference, source }),
      }),

    requestDownload: (id: string) =>
      request<{ downloadUrl: string; filename: string }>(
        `/api/materials/${encodeURIComponent(id)}/download`,
        { method: 'POST' }
      ),

    downloadFile: async (downloadUrl: string, filename: string): Promise<void> => {
      const headers = new Headers();
      if (inMemoryAuthToken) {
        headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
      }
      const resp = await fetch(downloadUrl, {
        method: 'GET',
        headers,
        credentials: 'include',
      });
      if (!resp.ok) {
        let errMessage = `Download failed with status ${resp.status}`;
        let errCode: string | undefined;
        try {
          const parsed = (await resp.json()) as { error?: string; code?: string };
          if (parsed?.error) errMessage = parsed.error;
          errCode = parsed?.code;
        } catch {
          // Non-JSON error response
        }
        throw new ApiError(errMessage, resp.status, errCode);
      }
      const blob = await resp.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(objectUrl);
    },
  },

  notifications: {
    list: () =>
      request<{ notifications: StudentNotificationItem[]; unreadCount: number }>(
        '/api/notifications'
      ),
    markRead: (id: string) =>
      request<{ notificationId: string; isRead: boolean; readAt: string }>(
        `/api/notifications/${id}/read`,
        { method: 'POST' }
      ),
    markAllRead: () =>
      request<{ ok: boolean; markedCount: number }>('/api/notifications/read-all', {
        method: 'POST',
      }),
    getPushConfig: () => request<PushConfigSummary>('/api/notifications/push-config'),
    getPreferences: () =>
      request<{ preferences: StudentNotificationPreferences }>('/api/notifications/preferences'),
    updatePreferences: (payload: {
      pushEnabled?: boolean;
      alarmEnabled?: boolean;
      timezone?: string;
      categories?: Partial<StudentNotificationPreferences['categories']>;
    }) =>
      request<{ preferences: StudentNotificationPreferences; message: string }>(
        '/api/notifications/preferences',
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      ),
    listDevices: () =>
      request<{ devices: RegisteredPushDeviceItem[] }>('/api/notifications/devices'),
    registerDevice: (payload: {
      token: string;
      deviceLabel?: string;
      browserName?: string | null;
      platform?: string | null;
    }) =>
      request<{ device: RegisteredPushDeviceItem; message: string }>(
        '/api/notifications/devices/register',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    removeDevice: (id: string) =>
      request<{ ok: boolean; message: string }>(
        `/api/notifications/devices/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      ),
    sendTest: () =>
      request<{
        notificationId: string;
        configured: boolean;
        pushSent: number;
        pushFailed: number;
        tokenCount: number;
        status: string;
        error?: string;
        message: string;
      }>('/api/notifications/test', { method: 'POST' }),
    getPendingAlarms: () =>
      request<{ alarmEnabled: boolean; alarms: PendingAlarmItem[] }>(
        '/api/notifications/pending-alarms'
      ),
    dismissAlarm: (notificationId: string, markRead = true) =>
      request<{ ok: boolean; notificationId: string }>(
        `/api/notifications/${encodeURIComponent(notificationId)}/alarm-dismiss`,
        {
          method: 'POST',
          body: JSON.stringify({ markRead }),
        }
      ),
    snoozeAlarm: (notificationId: string, minutes = 5) =>
      request<{ ok: boolean; notificationId: string; snoozedUntil: string }>(
        `/api/notifications/${encodeURIComponent(notificationId)}/alarm-snooze`,
        {
          method: 'POST',
          body: JSON.stringify({ minutes }),
        }
      ),
  },

  rewardChallenges: {
    getCurrent: () =>
      request<{ challenge: RewardChallengeSummary | null }>('/api/reward-challenges/current'),

    listHistory: () =>
      request<{ challenges: RewardChallengeSummary[] }>('/api/reward-challenges/history'),

    getMyHistory: () =>
      request<{ history: RewardChallengeStudentHistoryItem[] }>(
        '/api/reward-challenges/my/history'
      ),

    getDetail: (challengeId: string) =>
      request<{ challenge: RewardChallengeSummary }>(
        `/api/reward-challenges/${encodeURIComponent(challengeId)}`
      ),

    join: (challengeId: string) =>
      request<{ challenge: RewardChallengeSummary }>(
        `/api/reward-challenges/${encodeURIComponent(challengeId)}/join`,
        { method: 'POST' }
      ),

    startExam: (challengeId: string) =>
      request<RewardChallengeAttemptPayload>(
        `/api/reward-challenges/${encodeURIComponent(challengeId)}/start`,
        { method: 'POST' }
      ),

    getAttempt: (challengeId: string) =>
      request<RewardChallengeAttemptPayload>(
        `/api/reward-challenges/${encodeURIComponent(challengeId)}/attempt`
      ),

    saveAnswer: (
      challengeId: string,
      payload: {
        questionOrder: number;
        selectedOption?: OptionLetter | null;
        isMarkedForReview?: boolean;
      }
    ) =>
      request<{ ok: boolean; remainingSeconds: number }>(
        `/api/reward-challenges/${encodeURIComponent(challengeId)}/attempt/answer`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      ),

    submitExam: (
      challengeId: string,
      payload: {
        submissionSource: 'manual' | 'auto_timer';
        answers?: Array<{
          questionOrder: number;
          selectedOption: OptionLetter | null;
          isMarkedForReview?: boolean;
        }>;
      }
    ) =>
      request<RewardChallengeAttemptPayload & { confirmationMessage: string }>(
        `/api/reward-challenges/${encodeURIComponent(challengeId)}/attempt/submit`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),

    getLeaderboard: (challengeId: string) =>
      request<RewardChallengeLeaderboardResponse>(
        `/api/reward-challenges/${encodeURIComponent(challengeId)}/leaderboard`
      ),

    getWinner: (challengeId: string) =>
      request<{
        challengeId: string;
        challengeTitle: string;
        displayStatus: RewardChallengeSummary['displayStatus'];
        hasWinner: boolean;
        noValidParticipants: boolean;
        winner: RewardChallengeWinnerPublic | null;
        isCurrentUserWinner: boolean;
        myBankDetails: RewardChallengeBankDetailsData | null;
        myPayment: RewardChallengePaymentData | null;
      }>(`/api/reward-challenges/${encodeURIComponent(challengeId)}/winner`),

    submitBankDetails: (
      challengeId: string,
      payload: {
        bankName: string;
        accountNumber: string;
        accountName: string;
        correctionNote?: string;
      }
    ) =>
      request<{ bankDetails: RewardChallengeBankDetailsData; message: string }>(
        `/api/reward-challenges/${encodeURIComponent(challengeId)}/winner/bank-details`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
  },

  admin: {
    getOverview: () => request<{ overview: AdminOverview }>('/api/admin/overview'),

    listCourses: () => request<{ courses: AdminCourseItem[] }>('/api/admin/courses'),
    createCourse: (payload: {
      code: string;
      title: string;
      level?: string;
      faculty?: string;
      department?: string;
      semester?: string;
      description?: string;
      registrationFee: number;
      courseValue?: number;
      currency?: string;
      publicationStatus?: PublicationStatus;
      examCategory?: string;
      defaultDurationMinutes?: number;
      whatsappGroupLink?: string | null;
    }) =>
      request<{ course: AdminCourseItem }>('/api/admin/courses', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateCourse: (
      id: string,
      payload: Partial<{
        code: string;
        title: string;
        level: string;
        faculty: string;
        department: string;
        semester: string;
        description: string;
        registrationFee: number;
        courseValue: number;
        publicationStatus: PublicationStatus;
        examCategory: string;
        defaultDurationMinutes: number;
        whatsappGroupLink: string | null;
      }>
    ) =>
      request<{ course: AdminCourseItem }>(`/api/admin/courses/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    deleteCourse: (id: string, mode: 'safe' | 'force' = 'safe') =>
      request<CourseForceDeleteResult>(
        `/api/admin/courses/${encodeURIComponent(id)}?mode=${encodeURIComponent(mode)}`,
        { method: 'DELETE' }
      ),
    previewCourseMerge: (payload: {
      sourceCourseIds: string[];
      targetCourseId: string;
    }) =>
      request<{ preview: CourseMergePreviewResult }>('/api/admin/courses/merge/preview', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    mergeCourses: (payload: {
      sourceCourseIds: string[];
      targetCourseId: string;
      deleteSourceCourses?: boolean;
    }) =>
      request<CourseMergeResult>('/api/admin/courses/merge', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    clearCourseQuestions: (courseId: string) =>
      request<{
        courseId: string;
        courseCode: string;
        courseTitle: string;
        deletedCount: number;
        message: string;
      }>(`/api/admin/courses/${encodeURIComponent(courseId)}/questions`, {
        method: 'DELETE',
      }),

    getQuestionStats: () => request<QuestionStatsResponse>('/api/admin/questions/stats'),
    listQuestions: (
      courseIdOrFilters?:
        | string
        | {
            courseId?: string;
            difficulty?: QuestionDifficulty | '';
            search?: string;
            status?: 'all' | 'active' | 'inactive';
            publicationStatus?: 'all' | 'draft' | 'published';
            aiBatchId?: string;
            limit?: number;
          }
    ) => {
      const searchParams = new URLSearchParams();
      if (typeof courseIdOrFilters === 'string') {
        if (courseIdOrFilters) searchParams.set('courseId', courseIdOrFilters);
      } else if (courseIdOrFilters) {
        if (courseIdOrFilters.courseId) searchParams.set('courseId', courseIdOrFilters.courseId);
        if (courseIdOrFilters.difficulty) searchParams.set('difficulty', courseIdOrFilters.difficulty);
        if (courseIdOrFilters.search) searchParams.set('search', courseIdOrFilters.search);
        if (courseIdOrFilters.status) searchParams.set('status', courseIdOrFilters.status);
        if (courseIdOrFilters.publicationStatus) {
          searchParams.set('publicationStatus', courseIdOrFilters.publicationStatus);
        }
        if (courseIdOrFilters.aiBatchId) searchParams.set('aiBatchId', courseIdOrFilters.aiBatchId);
        if (courseIdOrFilters.limit) searchParams.set('limit', String(courseIdOrFilters.limit));
      }
      const qs = searchParams.toString();
      return request<{ questions: AdminQuestionItem[] }>(
        `/api/admin/questions${qs ? `?${qs}` : ''}`
      );
    },
    createQuestion: (
      payload:
        | FormData
        | {
            courseId: string;
            questionText: string;
            optionA: string;
            optionB: string;
            optionC: string;
            optionD: string;
            correctOption: OptionLetter;
            explanation?: string;
            difficulty: 'Easy' | 'Medium' | 'Hard';
            topic?: string;
            examYear?: number | null;
            publicationStatus?: QuestionPublicationStatus;
            isActive?: boolean;
          }
    ) =>
      request<{ question: AdminQuestionItem }>('/api/admin/questions', {
        method: 'POST',
        body: payload instanceof FormData ? payload : JSON.stringify(payload),
      }),
    updateQuestion: (
      id: string,
      payload: Partial<{
        courseId: string;
        questionText: string;
        optionA: string;
        optionB: string;
        optionC: string;
        optionD: string;
        correctOption: OptionLetter;
        explanation: string;
        difficulty: 'Easy' | 'Medium' | 'Hard';
        topic: string;
        examYear: number | null;
        isActive: boolean;
        publicationStatus: QuestionPublicationStatus;
      }>
    ) =>
      request<{ question: AdminQuestionItem }>(`/api/admin/questions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    publishQuestion: (id: string) =>
      request<{ question: AdminQuestionItem; message: string }>(
        `/api/admin/questions/${encodeURIComponent(id)}/publish`,
        { method: 'POST' }
      ),
    publishQuestionsBatch: (questionIds: string[]) =>
      request<{ publishedCount: number; publishedIds: string[]; message: string }>(
        '/api/admin/questions/publish-batch',
        {
          method: 'POST',
          body: JSON.stringify({ questionIds }),
        }
      ),
    uploadQuestionImages: (questionId: string, files: File[], caption?: string) => {
      const fd = new FormData();
      for (const file of files) {
        fd.append('images', file);
      }
      if (caption?.trim()) fd.append('caption', caption.trim());
      return request<{ images: QuestionImageItem[]; message: string }>(
        `/api/admin/questions/${encodeURIComponent(questionId)}/images`,
        {
          method: 'POST',
          body: fd,
        }
      );
    },
    replaceQuestionImage: (questionId: string, imageId: string, file: File) => {
      const fd = new FormData();
      fd.append('image', file);
      return request<{ images: QuestionImageItem[]; message: string }>(
        `/api/admin/questions/${encodeURIComponent(questionId)}/images/${encodeURIComponent(imageId)}/replace`,
        {
          method: 'POST',
          body: fd,
        }
      );
    },
    deleteQuestionImage: (questionId: string, imageId: string) =>
      request<{ deletedImageId: string; images: QuestionImageItem[]; message: string }>(
        `/api/admin/questions/${encodeURIComponent(questionId)}/images/${encodeURIComponent(imageId)}`,
        { method: 'DELETE' }
      ),
    generateQuestions: (payload: {
      courseId: string;
      topic: string;
      difficulty: 'Easy' | 'Medium' | 'Hard';
      count: number;
    }) =>
      request<{ batchId?: string; questions: AdminQuestionItem[] }>(
        '/api/admin/questions/generate',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    deleteQuestion: (id: string) =>
      request<{ deletedId: string }>(`/api/admin/questions/${id}`, { method: 'DELETE' }),

    ai: {
      getSettings: () =>
        request<{ settings: AiSettingsSummary }>('/api/admin/ai/settings'),
      saveSettings: (payload: {
        apiKey?: string;
        clearStoredKey?: boolean;
        modelName?: string;
      }) =>
        request<{ settings: AiSettingsSummary; message: string }>('/api/admin/ai/settings', {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
      testConnection: (payload?: {
        apiKey?: string;
        modelName?: string;
      }) =>
        request<{ ok: boolean; message: string; settings: AiSettingsSummary }>(
          '/api/admin/ai/test',
          {
            method: 'POST',
            body: JSON.stringify(payload ?? {}),
          }
        ),
      generateQuestions: (formData: FormData) =>
        request<{
          batchId: string;
          count: number;
          message: string;
          questions: AdminQuestionItem[];
        }>('/api/admin/ai/generate-questions', {
          method: 'POST',
          body: formData,
        }),
      regenerateQuestion: (
        questionId: string,
        payload?: { instruction?: string; sourceExcerpt?: string }
      ) =>
        request<{ question: AdminQuestionItem; message: string }>(
          `/api/admin/ai/regenerate-question/${encodeURIComponent(questionId)}`,
          {
            method: 'POST',
            body: JSON.stringify(payload ?? {}),
          }
        ),
    },

    listMaterials: () =>
      request<{ materials: StudyMaterialItem[] }>('/api/admin/materials'),
    uploadMaterial: (formData: FormData) =>
      request<{ material: StudyMaterialItem }>('/api/admin/materials/upload', {
        method: 'POST',
        body: formData,
      }),
    updateMaterial: (
      id: string,
      payload: {
        title?: string;
        description?: string;
        category?: MaterialCategory;
        courseId?: string | null;
        faculty?: string;
        department?: string;
        academicLevel?: string;
        semester?: string;
        publicationStatus?: MaterialPublicationStatus;
        price?: number;
      }
    ) =>
      request<{ material: StudyMaterialItem; message: string }>(
        `/api/admin/materials/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      ),
    replaceMaterialFile: (id: string, file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return request<{ material: StudyMaterialItem; message: string }>(
        `/api/admin/materials/${encodeURIComponent(id)}/replace-file`,
        {
          method: 'POST',
          body: fd,
        }
      );
    },
    deleteMaterial: (id: string) =>
      request<{ deletedId: string }>(`/api/admin/materials/${id}`, { method: 'DELETE' }),
    getMaterialSales: (filters?: {
      search?: string;
      courseId?: string;
      materialId?: string;
      paymentStatus?: PaymentStatus | '';
      dateFrom?: string;
      dateTo?: string;
    }) => {
      const search = new URLSearchParams();
      if (filters?.search) search.set('search', filters.search);
      if (filters?.courseId) search.set('courseId', filters.courseId);
      if (filters?.materialId) search.set('materialId', filters.materialId);
      if (filters?.paymentStatus) search.set('paymentStatus', filters.paymentStatus);
      if (filters?.dateFrom) search.set('dateFrom', filters.dateFrom);
      if (filters?.dateTo) search.set('dateTo', filters.dateTo);
      const qs = search.toString();
      return request<AdminMaterialSalesReport>(
        `/api/admin/materials/sales${qs ? `?${qs}` : ''}`
      );
    },
    getMaterialSalesExportUrl: (filters?: {
      search?: string;
      courseId?: string;
      materialId?: string;
      paymentStatus?: PaymentStatus | '';
      dateFrom?: string;
      dateTo?: string;
    }) => {
      const search = new URLSearchParams();
      if (filters?.search) search.set('search', filters.search);
      if (filters?.courseId) search.set('courseId', filters.courseId);
      if (filters?.materialId) search.set('materialId', filters.materialId);
      if (filters?.paymentStatus) search.set('paymentStatus', filters.paymentStatus);
      if (filters?.dateFrom) search.set('dateFrom', filters.dateFrom);
      if (filters?.dateTo) search.set('dateTo', filters.dateTo);
      const qs = search.toString();
      return `/api/admin/materials/sales/export${qs ? `?${qs}` : ''}`;
    },

    listAnnouncements: () =>
      request<{ announcements: AnnouncementItem[] }>('/api/admin/announcements'),
    createAnnouncement: (payload: {
      title: string;
      body: string;
      isPinned?: boolean;
      isActive?: boolean;
    }) =>
      request<{ announcement: AnnouncementItem }>('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    deleteAnnouncement: (id: string) =>
      request<{ deletedId: string }>(`/api/admin/announcements/${id}`, {
        method: 'DELETE',
      }),

    listRegistrations: (filters?: {
      search?: string;
      courseId?: string;
      packageId?: string;
      registrationScope?: 'all' | 'package' | 'course' | 'migrated';
      paymentStatus?: PaymentStatus | '';
      dateFrom?: string;
      dateTo?: string;
    }) => {
      const search = new URLSearchParams();
      if (filters?.search) search.set('search', filters.search);
      if (filters?.courseId) search.set('courseId', filters.courseId);
      if (filters?.packageId) search.set('packageId', filters.packageId);
      if (filters?.registrationScope && filters.registrationScope !== 'all') {
        search.set('registrationScope', filters.registrationScope);
      }
      if (filters?.paymentStatus) search.set('paymentStatus', filters.paymentStatus);
      if (filters?.dateFrom) search.set('dateFrom', filters.dateFrom);
      if (filters?.dateTo) search.set('dateTo', filters.dateTo);
      const qs = search.toString();
      return request<{ registrations: AdminRegistrationItem[] }>(
        `/api/admin/registrations${qs ? `?${qs}` : ''}`
      );
    },

    getRegistrationsExportUrl: (filters?: {
      search?: string;
      courseId?: string;
      packageId?: string;
      registrationScope?: 'all' | 'package' | 'course' | 'migrated';
      paymentStatus?: PaymentStatus | '';
      dateFrom?: string;
      dateTo?: string;
    }) => {
      const search = new URLSearchParams();
      if (filters?.search) search.set('search', filters.search);
      if (filters?.courseId) search.set('courseId', filters.courseId);
      if (filters?.packageId) search.set('packageId', filters.packageId);
      if (filters?.registrationScope && filters.registrationScope !== 'all') {
        search.set('registrationScope', filters.registrationScope);
      }
      if (filters?.paymentStatus) search.set('paymentStatus', filters.paymentStatus);
      if (filters?.dateFrom) search.set('dateFrom', filters.dateFrom);
      if (filters?.dateTo) search.set('dateTo', filters.dateTo);
      const qs = search.toString();
      return `/api/admin/registrations/export${qs ? `?${qs}` : ''}`;
    },

    listPayments: (filters?: {
      status?: PaymentStatus | '';
      courseId?: string;
      packageId?: string;
      paymentScope?: 'all' | 'package' | 'course';
      studentId?: string;
      search?: string;
      dateFrom?: string;
      dateTo?: string;
    }) => {
      const search = new URLSearchParams();
      if (filters?.status) search.set('status', filters.status);
      if (filters?.courseId) search.set('courseId', filters.courseId);
      if (filters?.packageId) search.set('packageId', filters.packageId);
      if (filters?.paymentScope && filters.paymentScope !== 'all') {
        search.set('paymentScope', filters.paymentScope);
      }
      if (filters?.studentId) search.set('studentId', filters.studentId);
      if (filters?.search) search.set('search', filters.search);
      if (filters?.dateFrom) search.set('dateFrom', filters.dateFrom);
      if (filters?.dateTo) search.set('dateTo', filters.dateTo);
      const qs = search.toString();
      return request<{ payments: AdminPaymentRecord[] }>(
        `/api/admin/payments${qs ? `?${qs}` : ''}`
      );
    },

    reverifyPayment: (paymentId: string) =>
      request<PaymentVerifyOutcome>(`/api/admin/payments/${paymentId}/reverify`, {
        method: 'POST',
      }),

    approveBankTransfer: (payload: AdminBankTransferApprovePayload) =>
      request<AdminBankTransferApproveResponse>('/api/admin/payments/approve-bank-transfer', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    listVerificationLogs: (filters?: {
      result?: PaymentVerificationResult | '';
      courseId?: string;
      packageId?: string;
      search?: string;
    }) => {
      const search = new URLSearchParams();
      if (filters?.result) search.set('result', filters.result);
      if (filters?.courseId) search.set('courseId', filters.courseId);
      if (filters?.packageId) search.set('packageId', filters.packageId);
      if (filters?.search) search.set('search', filters.search);
      const qs = search.toString();
      return request<{
        logs: AdminPaymentVerificationLog[];
        summary: { total: number; counts: Record<string, number> };
      }>(`/api/admin/verification-logs${qs ? `?${qs}` : ''}`);
    },

    reverifyVerificationLog: (logId: string) =>
      request<{
        logId: string;
        paystackStatus: string;
        paystackAmountKobo: number | null;
        paystackCurrency: string | null;
        paystackCustomerEmail: string | null;
        paystackTransactionId: string | null;
        paystackPayload: Record<string, unknown>;
        message: string;
      }>(`/api/admin/verification-logs/${encodeURIComponent(logId)}/reverify`, {
        method: 'POST',
      }),

    resolveVerificationLog: (
      logId: string,
      payload: {
        action: 'approve_activate' | 'reject';
        studentId?: string;
        courseId?: string;
        packageId?: string;
        resolutionNote: string;
        reverifyLive?: boolean;
      }
    ) =>
      request<{
        logId: string;
        verificationResult: PaymentVerificationResult;
        outcome: PaymentVerifyOutcome | null;
        message: string;
      }>(`/api/admin/verification-logs/${encodeURIComponent(logId)}/resolve`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    getPaymentResetPreview: () =>
      request<{ preview: PaymentResetPreview; backups: PaymentBackupSummary[] }>(
        '/api/admin/payments/reset-preview'
      ),

    createPaymentBackup: (label?: string) =>
      request<{
        backup: PaymentBackupSummary;
        preview: PaymentResetPreview;
        backups: PaymentBackupSummary[];
        message: string;
      }>('/api/admin/payments/backup', {
        method: 'POST',
        body: JSON.stringify({ label }),
      }),

    getPaymentBackupExportUrl: (backupId: string) =>
      `/api/admin/payments/backup/${encodeURIComponent(backupId)}/export`,

    restorePaymentBackupFile: (
      file: File,
      restoreMode: PaymentBackupRestoreMode = 'merge'
    ) => {
      const fd = new FormData();
      fd.append('backupFile', file);
      fd.append('restoreMode', restoreMode);
      return request<
        PaymentBackupRestoreResult & {
          preview: PaymentResetPreview;
          backups: PaymentBackupSummary[];
        }
      >('/api/admin/payments/restore-file', {
        method: 'POST',
        body: fd,
      });
    },

    restoreSavedPaymentBackup: (
      backupId: string,
      restoreMode: PaymentBackupRestoreMode = 'merge'
    ) =>
      request<
        PaymentBackupRestoreResult & {
          preview: PaymentResetPreview;
          backups: PaymentBackupSummary[];
        }
      >(`/api/admin/payments/backup/${encodeURIComponent(backupId)}/restore`, {
        method: 'POST',
        body: JSON.stringify({ restoreMode }),
      }),

    resetTestPayments: () =>
      request<{
        removedCount: number;
        backupId: string;
        preview: PaymentResetPreview;
        backups: PaymentBackupSummary[];
        message: string;
      }>('/api/admin/payments/reset-test', { method: 'POST' }),

    resetAllPayments: (payload: {
      backupId: string;
      acknowledgeConsequences: boolean;
      confirmation: string;
    }) =>
      request<{
        deletedPaymentsCount: number;
        preservedRegistrationsCount: number;
        verifiedBackupId: string;
        preview: PaymentResetPreview;
        backups: PaymentBackupSummary[];
        message: string;
      }>('/api/admin/payments/reset-all', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    getBranding: () =>
      request<{
        branding: SiteBrandingData;
        founder: FounderProfileData;
        recentBackups: PaymentBackupSummary[];
      }>('/api/admin/branding'),

    updateBranding: (payload: Partial<SiteBrandingData>) =>
      request<{
        branding: SiteBrandingData;
        founder: FounderProfileData;
        message: string;
      }>('/api/admin/branding', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),

    updateFounder: (payload: Partial<FounderProfileData>) =>
      request<{
        branding: SiteBrandingData;
        founder: FounderProfileData;
        message: string;
      }>('/api/admin/founder', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),

    uploadBrandingAsset: (slot: 'logo' | 'favicon' | 'founder-photo', file: File) => {
      const fd = new FormData();
      fd.append('slot', slot);
      fd.append('file', file);
      return request<{
        slot: string;
        url: string;
        branding: SiteBrandingData;
        founder: FounderProfileData;
        message: string;
      }>('/api/admin/branding/upload', {
        method: 'POST',
        body: fd,
      });
    },

    listUsers: (filters?: { search?: string; status?: AccountStatus | '' }) => {
      const search = new URLSearchParams();
      if (filters?.search) search.set('search', filters.search);
      if (filters?.status) search.set('status', filters.status);
      const qs = search.toString();
      return request<{ users: SafeUser[] }>(`/api/admin/users${qs ? `?${qs}` : ''}`);
    },
    getStudentProfile: (studentId: string) =>
      request<AdminStudentProfile>(`/api/admin/users/${studentId}/profile`),
    updateUser: (
      id: string,
      payload: { isActive?: boolean; role?: SafeUser['role']; examTarget?: string }
    ) =>
      request<{ user: SafeUser }>(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    suspendUser: (id: string, reason?: string) =>
      request<{ user: SafeUser; message: string }>(`/api/admin/users/${id}/suspend`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    reactivateUser: (id: string) =>
      request<{ user: SafeUser; message: string }>(`/api/admin/users/${id}/reactivate`, {
        method: 'POST',
      }),
    deleteUser: (id: string, payload: { confirmation?: string; confirmEmail?: string }) =>
      request<{
        deletedId: string;
        deletedStudentRef: string;
        anonymizedPaymentsCount: number;
        message: string;
      }>(`/api/admin/users/${id}`, {
        method: 'DELETE',
        body: JSON.stringify(payload),
      }),
    previewStudentMerge: (payload: {
      sourceUserIds: string[];
      targetUserId: string;
    }) =>
      request<{ preview: StudentMergePreviewResult }>('/api/admin/users/merge/preview', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    mergeStudents: (payload: {
      sourceUserIds: string[];
      targetUserId: string;
      afterMergeAction: StudentMergeAfterAction;
      note?: string;
    }) =>
      request<StudentMergeResult>('/api/admin/users/merge', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    deleteMergedSuspendedStudents: (payload: {
      studentIds?: string[];
      confirmation: string;
    }) =>
      request<DeleteMergedSuspendedStudentsResult>('/api/admin/users/merged-suspended', {
        method: 'DELETE',
        body: JSON.stringify(payload),
      }),
    sendUserNotification: (id: string, payload: { title: string; message: string }) =>
      request<{ notification: Record<string, unknown>; message: string }>(
        `/api/admin/users/${id}/notifications`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    listNotifications: (filters?: { search?: string; type?: NotificationType | '' }) => {
      const search = new URLSearchParams();
      if (filters?.search) search.set('search', filters.search);
      if (filters?.type) search.set('type', filters.type);
      const qs = search.toString();
      return request<{ notifications: AdminNotificationRecord[] }>(
        `/api/admin/notifications${qs ? `?${qs}` : ''}`
      );
    },

    notificationCenter: {
      getOverview: () =>
        request<AdminNotificationCenterOverview>('/api/admin/notifications-center/overview'),
      getFcmSettings: () =>
        request<{ settings: FcmSettingsSummary }>('/api/admin/notifications-center/fcm-settings'),
      saveFcmSettings: (payload: {
        vapidKey?: string;
        serviceAccountJson?: string;
        clearStoredKeys?: boolean;
      }) =>
        request<{ settings: FcmSettingsSummary; message: string }>(
          '/api/admin/notifications-center/fcm-settings',
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          }
        ),
      testFcmSettings: () =>
        request<{ ok: boolean; message: string; settings: FcmSettingsSummary }>(
          '/api/admin/notifications-center/fcm-settings/test',
          {
            method: 'POST',
          }
        ),
      sendOrSchedule: (payload: {
        title: string;
        message: string;
        category: NotificationCategoryKey;
        priority: NotificationPriority;
        alarmEnabled: boolean;
        targetScope: 'all_students' | 'selected_students' | 'course_registered';
        targetCourseId?: string | null;
        targetUserIds?: string[];
        scheduledFor?: string | null;
        timezone?: string;
        actionLabel?: string | null;
        actionUrl?: string | null;
      }) =>
        request<{
          jobId: string;
          scheduled: boolean;
          status: string;
          totalRecipients: number;
          inAppSentCount: number;
          pushSentCount: number;
          pushFailedCount: number;
          message: string;
        }>('/api/admin/notifications-center/send', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      listJobs: (status?: string) => {
        const qs = status ? `?status=${encodeURIComponent(status)}` : '';
        return request<{ jobs: AdminScheduledNotificationJob[] }>(
          `/api/admin/notifications-center/jobs${qs}`
        );
      },
      cancelJob: (jobId: string) =>
        request<{ ok: boolean; message: string }>(
          `/api/admin/notifications-center/jobs/${encodeURIComponent(jobId)}/cancel`,
          { method: 'POST' }
        ),
      retryJob: (jobId: string) =>
        request<{ ok: boolean; message: string }>(
          `/api/admin/notifications-center/jobs/${encodeURIComponent(jobId)}/retry`,
          { method: 'POST' }
        ),
      syncChallengeReminders: () =>
        request<{ ok: boolean; message: string }>(
          '/api/admin/notifications-center/sync-challenges',
          { method: 'POST' }
        ),
      listTutorials: () =>
        request<{ tutorials: AdminTutorialScheduleItem[] }>(
          '/api/admin/notifications-center/tutorials'
        ),
      createTutorial: (payload: {
        title: string;
        description?: string;
        courseId?: string | null;
        meetingLink?: string | null;
        venue?: string | null;
        startsAt: string;
        endsAt?: string | null;
        timezone?: string;
        targetScope: 'all_students' | 'course_registered';
      }) =>
        request<{ id: string; message: string }>('/api/admin/notifications-center/tutorials', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      updateTutorial: (
        id: string,
        payload: {
          title?: string;
          description?: string;
          courseId?: string | null;
          meetingLink?: string | null;
          venue?: string | null;
          startsAt?: string;
          endsAt?: string | null;
          timezone?: string;
          targetScope?: 'all_students' | 'course_registered';
          status?: 'scheduled' | 'cancelled' | 'completed';
        }
      ) =>
        request<{ ok: boolean; message: string }>(
          `/api/admin/notifications-center/tutorials/${encodeURIComponent(id)}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          }
        ),
      cancelTutorial: (id: string) =>
        request<{ ok: boolean; message: string }>(
          `/api/admin/notifications-center/tutorials/${encodeURIComponent(id)}/cancel`,
          { method: 'POST' }
        ),
      deleteTutorial: (id: string) =>
        request<{ ok: boolean; message: string }>(
          `/api/admin/notifications-center/tutorials/${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        ),
    },

    listResults: () =>
      request<{
        results: Array<{
          id: string;
          userId: string;
          studentName: string;
          studentEmail: string;
          courseCode: string | null;
          courseTitle: string | null;
          scorePercentage: number | null;
          correctCount: number | null;
          totalQuestions: number;
          timeSpentSeconds: number;
          submittedAt: string | null;
        }>;
      }>('/api/admin/results'),

    getEmailStatus: (verify = false) =>
      request<AdminEmailStatusOverview>(
        `/api/admin/email/status${verify ? '?verify=true' : ''}`
      ),

    testEmailConnection: () =>
      request<{ ok: boolean; scopeNote?: string } & AdminEmailStatusOverview>(
        '/api/admin/email/test-connection',
        {
          method: 'POST',
        }
      ),

    sendTestEmail: (toEmail?: string) =>
      request<
        {
          ok: boolean;
          accepted?: boolean;
          deliveredConfirmed?: boolean;
          deliveryStatus?: string;
          message: string;
        } & AdminEmailStatusOverview
      >('/api/admin/email/send-test', {
        method: 'POST',
        body: JSON.stringify(toEmail ? { toEmail } : {}),
      }),

    gst111: {
      listStudents: (filters?: {
        search?: string;
        status?: 'all' | 'active' | 'locked' | 'admin_manual';
      }) => {
        const search = new URLSearchParams();
        if (filters?.search) search.set('search', filters.search);
        if (filters?.status && filters.status !== 'all') search.set('status', filters.status);
        const qs = search.toString();
        return request<Gst111StudentsResponse>(
          `/api/admin/gst111/students${qs ? `?${qs}` : ''}`
        );
      },

      getStudentHistory: (studentId: string) =>
        request<{ history: Gst111ActivationHistoryItem[] }>(
          `/api/admin/gst111/students/${encodeURIComponent(studentId)}/history`
        ),

      activate: (payload: {
        studentId: string;
        courseId?: string;
        courseCode?: string;
        note?: string;
      }) =>
        request<{
          registrationId: string;
          studentId: string;
          studentRegistrationCode: string;
          courseId: string;
          courseCode: string;
          activationSource: 'admin_manual';
          historyEntry: Gst111ActivationHistoryItem;
          message: string;
        }>('/api/admin/gst111/activate', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

      deactivate: (payload: {
        studentId: string;
        courseId?: string;
        courseCode?: string;
        reason?: string;
      }) =>
        request<{
          registrationId: string;
          studentId: string;
          studentRegistrationCode: string;
          courseId: string;
          courseCode: string;
          historyEntry: Gst111ActivationHistoryItem;
          message: string;
        }>('/api/admin/gst111/deactivate', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
    },

    rewardChallenges: {
      list: () =>
        request<{ challenges: RewardChallengeSummary[] }>('/api/admin/reward-challenges'),

      create: (payload: {
        title: string;
        description?: string;
        rewardAmount?: number;
        rewardCurrency?: string;
        durationMinutes?: number;
        questionCount?: number;
        selectionMode?: RewardChallengeSelectionMode;
        challengeOpenAt?: string;
        examStartAt?: string;
        examEndAt?: string;
        winnerAnnouncementAt?: string;
        challengeCloseAt?: string | null;
        featureImmediately?: boolean;
      }) =>
        request<{ challenge: RewardChallengeSummary }>('/api/admin/reward-challenges', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

      getOverview: (challengeId: string) =>
        request<{
          challenge: RewardChallengeSummary;
          overview: RewardChallengeAdminOverview;
        }>(`/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/overview`),

      updateSettings: (
        challengeId: string,
        payload: {
          title?: string;
          description?: string;
          rewardAmount?: number;
          rewardCurrency?: string;
          isFeatured?: boolean;
          durationMinutes?: number;
          questionCount?: number;
          selectionMode?: RewardChallengeSelectionMode;
          challengeOpenAt?: string;
          examStartAt?: string;
          examEndAt?: string;
          winnerAnnouncementAt?: string;
          challengeCloseAt?: string | null;
        }
      ) =>
        request<{ challenge: RewardChallengeSummary; message: string }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/settings`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        ),

      activate: (challengeId: string) =>
        request<{ challenge: RewardChallengeSummary; message: string }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/activate`,
          { method: 'POST' }
        ),

      deactivate: (challengeId: string) =>
        request<{ challenge: RewardChallengeSummary; message: string }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/deactivate`,
          { method: 'POST' }
        ),

      sync: (challengeId: string) =>
        request<{ challenge: RewardChallengeSummary; message: string }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/sync`,
          { method: 'POST' }
        ),

      resetResults: (challengeId: string) =>
        request<{
          challenge: RewardChallengeSummary;
          deletedAttempts: number;
          clearedWinners: number;
          message: string;
        }>(`/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/reset-results`, {
          method: 'POST',
        }),

      listQuestions: (challengeId: string) =>
        request<{ questions: RewardChallengeAdminQuestion[] }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/questions`
        ),

      createQuestion: (
        challengeId: string,
        payload: {
          questionText: string;
          optionA: string;
          optionB: string;
          optionC: string;
          optionD: string;
          correctOption: OptionLetter;
          explanation?: string;
          subjectCategory?: string;
          publicationStatus?: QuestionPublicationStatus;
        }
      ) =>
        request<{ question: RewardChallengeAdminQuestion }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/questions`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),

      updateQuestion: (
        challengeId: string,
        questionId: string,
        payload: Partial<{
          questionText: string;
          optionA: string;
          optionB: string;
          optionC: string;
          optionD: string;
          correctOption: OptionLetter;
          explanation: string;
          subjectCategory: string;
          publicationStatus: QuestionPublicationStatus;
          sortOrder: number;
        }>
      ) =>
        request<{ question: RewardChallengeAdminQuestion }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/questions/${encodeURIComponent(questionId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        ),

      deleteQuestion: (challengeId: string, questionId: string) =>
        request<{ deletedId: string }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/questions/${encodeURIComponent(questionId)}`,
          { method: 'DELETE' }
        ),

      publishQuestionsBatch: (
        challengeId: string,
        payload: { questionIds?: string[]; publishAllDrafts?: boolean }
      ) =>
        request<{ publishedCount: number; publishedIds: string[]; message: string }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/questions/publish-batch`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),

      bulkUploadQuestions: (
        challengeId: string,
        file: File,
        publicationStatus: QuestionPublicationStatus = 'published'
      ) => {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('publicationStatus', publicationStatus);
        return request<{
          count: number;
          questions: RewardChallengeAdminQuestion[];
          message: string;
        }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/questions/bulk-upload`,
          {
            method: 'POST',
            body: fd,
          }
        );
      },

      aiGenerateQuestions: (
        challengeId: string,
        payload: {
          count: number;
          subjectCategory?: string;
          instructions?: string;
          document?: File | null;
        }
      ) => {
        const fd = new FormData();
        fd.append('count', String(payload.count));
        if (payload.subjectCategory) fd.append('subjectCategory', payload.subjectCategory);
        if (payload.instructions) fd.append('instructions', payload.instructions);
        if (payload.document) fd.append('document', payload.document);
        return request<{
          drafts: RewardChallengeAiDraftQuestion[];
          count: number;
          message: string;
        }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/questions/ai-generate`,
          {
            method: 'POST',
            body: fd,
          }
        );
      },

      aiSaveBatch: (
        challengeId: string,
        payload: {
          questions: Array<RewardChallengeAiDraftQuestion & { publicationStatus?: QuestionPublicationStatus }>;
          sourceType?: 'manual' | 'bulk_upload' | 'ai_generated';
          publicationStatus?: QuestionPublicationStatus;
        }
      ) =>
        request<{
          count: number;
          questions: RewardChallengeAdminQuestion[];
          message: string;
        }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/questions/ai-save-batch`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),

      listParticipants: (challengeId: string) =>
        request<{ participants: RewardChallengeAdminParticipantItem[] }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/participants`
        ),

      getLeaderboard: (challengeId: string) =>
        request<RewardChallengeLeaderboardResponse>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/leaderboard`
        ),

      announceWinner: (challengeId: string, forceEndOpenAttempts = false) =>
        request<{
          challenge: RewardChallengeSummary | null;
          finalizedNow: boolean;
          winner: {
            studentId: string;
            studentName: string;
            score: number;
            totalQuestions: number;
          } | null;
          message: string;
        }>(`/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/winner/announce`, {
          method: 'POST',
          body: JSON.stringify({ forceEndOpenAttempts }),
        }),

      getWinnerPayment: (challengeId: string) =>
        request<{
          challenge: RewardChallengeSummary;
          winnerPayment: RewardChallengeAdminWinnerPayment | null;
        }>(`/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/winner-payment`),

      listAllPayments: () =>
        request<{ payments: RewardChallengePaymentData[] }>(
          '/api/admin/reward-challenges/payments/all'
        ),

      updatePaymentStatus: (
        challengeId: string,
        payload: {
          paymentStatus: 'payment_pending' | 'payment_processing';
          paymentReference?: string;
          adminNote?: string;
        }
      ) =>
        request<{ paymentStatus: string; message: string }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/payment/status`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        ),

      markPaymentPaid: (
        challengeId: string,
        payload: {
          confirmedTransfer: true;
          paymentReference?: string;
          adminNote?: string;
        }
      ) =>
        request<{ payment: RewardChallengePaymentData; message: string }>(
          `/api/admin/reward-challenges/${encodeURIComponent(challengeId)}/payment/mark-paid`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),
    },

    packages: {
      list: () =>
        request<{ packages: RegistrationPackageAdminItem[] }>('/api/admin/packages'),

      create: (payload: {
        name: string;
        description: string;
        price: number;
        courseIds: string[];
        tutorialGroupLink?: string | null;
        status: PackageStatus;
      }) =>
        request<{ package: RegistrationPackageAdminItem }>('/api/admin/packages', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

      update: (
        id: string,
        payload: {
          name?: string;
          description?: string;
          price?: number;
          courseIds?: string[];
          tutorialGroupLink?: string | null;
          status?: PackageStatus;
        }
      ) =>
        request<{ package: RegistrationPackageAdminItem }>(
          `/api/admin/packages/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        ),

      updateStatus: (id: string, status: PackageStatus) =>
        request<{ package: RegistrationPackageAdminItem }>(
          `/api/admin/packages/${encodeURIComponent(id)}/status`,
          {
            method: 'PATCH',
            body: JSON.stringify({ status }),
          }
        ),

      getDeletePreview: (id: string) =>
        request<PackageDeletePreview>(
          `/api/admin/packages/${encodeURIComponent(id)}/delete-preview`
        ),

      delete: (
        id: string,
        options?: {
          mode?: 'safe' | 'merge' | 'force';
          targetPackageId?: string;
          revokeAccessGrants?: boolean;
        }
      ) =>
        request<PackageDeleteResult>(`/api/admin/packages/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          body: JSON.stringify(options ?? { mode: 'safe' }),
        }),
    },

    migration: {
      preview: (payload: {
        packageId: string;
        courseIds: string[];
        matchMode: MigrationMatchMode;
        search?: string;
      }) =>
        request<MigrationPreviewResponse>('/api/admin/migration/preview', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

      grant: (payload: {
        packageId: string;
        courseIds: string[];
        matchMode: MigrationMatchMode;
        studentIds?: string[];
      }) =>
        request<MigrationGrantResponse>('/api/admin/migration/grant', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

      logs: () =>
        request<{ logs: StudentMigrationLogItem[] }>('/api/admin/migration/logs'),

      deleteBatchLog: (batchId: string, rollbackRegistrations = false) =>
        request<DeleteMigrationBatchResult>(
          `/api/admin/migration/logs/${encodeURIComponent(batchId)}?rollbackRegistrations=${rollbackRegistrations ? 'true' : 'false'}`,
          {
            method: 'DELETE',
            body: JSON.stringify({ rollbackRegistrations }),
          }
        ),

      getStudent: (studentId: string) =>
        request<StudentMigrationEditDetail>(
          `/api/admin/migration/student/${encodeURIComponent(studentId)}`
        ),

      editStudent: (
        studentId: string,
        payload: {
          targetPackageId?: string | null;
          revokePackageIds?: string[];
          unlockedCourseIds: string[];
          note?: string;
        }
      ) =>
        request<EditStudentMigrationResponse>(
          `/api/admin/migration/student/${encodeURIComponent(studentId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        ),

      deletePackageRegistration: (registrationId: string, removeGrants = true) =>
        request<DeletePackageRegistrationResult>(
          `/api/admin/migration/package-registration/${encodeURIComponent(registrationId)}?removeGrants=${removeGrants ? 'true' : 'false'}`,
          {
            method: 'DELETE',
            body: JSON.stringify({ removeGrants }),
          }
        ),

      deleteStudentMigrations: (
        studentId: string,
        options?: { removeGrants?: boolean; includePaidPackages?: boolean }
      ) =>
        request<DeleteStudentMigrationRecordsResult>(
          `/api/admin/migration/student/${encodeURIComponent(studentId)}`,
          {
            method: 'DELETE',
            body: JSON.stringify(options ?? { removeGrants: true, includePaidPackages: false }),
          }
        ),

      mergePreview: (payload: {
        sourcePackageIds: string[];
        targetPackageId: string;
        studentIds?: string[];
        extraCourseIds?: string[];
        includeTargetPackageCourses?: boolean;
        includeSourceStudentGrants?: boolean;
      }) =>
        request<MergeMigrationPreviewResponse>('/api/admin/migration/merge/preview', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

      merge: (payload: {
        sourcePackageIds: string[];
        targetPackageId: string;
        studentIds?: string[];
        extraCourseIds?: string[];
        includeTargetPackageCourses?: boolean;
        includeSourceStudentGrants?: boolean;
        revokeSourcePackages?: boolean;
        deleteSourcePackages?: boolean;
        note?: string;
      }) =>
        request<MergeMigrationExecuteResponse>('/api/admin/migration/merge', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
    },

    studentCredentials: {
      lookup: (query: string) =>
        request<{ query: string; matches: SuperAdminStudentCredentialMatch[] }>(
          '/api/admin/student-credentials/lookup',
          {
            method: 'POST',
            body: JSON.stringify({ query }),
          }
        ),

      setPassword: (studentId: string, newPassword: string) =>
        request<{ student: SuperAdminStudentCredentialMatch; message: string }>(
          `/api/admin/student-credentials/${encodeURIComponent(studentId)}/set-password`,
          {
            method: 'POST',
            body: JSON.stringify({ newPassword }),
          }
        ),
    },

    getRegistrationReports: (filters?: {
      search?: string;
      packageId?: string;
      courseId?: string;
      paymentStatus?: string;
      migrationStatus?: string;
    }) => {
      const search = new URLSearchParams();
      if (filters?.search) search.set('search', filters.search);
      if (filters?.packageId) search.set('packageId', filters.packageId);
      if (filters?.courseId) search.set('courseId', filters.courseId);
      if (filters?.paymentStatus) search.set('paymentStatus', filters.paymentStatus);
      if (filters?.migrationStatus) search.set('migrationStatus', filters.migrationStatus);
      const qs = search.toString();
      return request<AdminRegistrationReportsResponse>(
        `/api/admin/registration-reports${qs ? `?${qs}` : ''}`
      );
    },

    grantManualCbtAccess: (payload: {
      studentId: string;
      courseId: string;
      note?: string;
    }) =>
      request<{
        studentId: string;
        courseId: string;
        courseCode: string;
        courseTitle: string;
        message: string;
      }>('/api/admin/cbt-access/manual-grant', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
};
