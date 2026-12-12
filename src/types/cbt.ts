export type UserRole = 'student' | 'admin' | 'super_admin';
export type AccountStatus = 'active' | 'suspended';
export type NotificationType =
  | 'admin_direct'
  | 'payment_success'
  | 'system'
  | 'urgent'
  | 'tutorial_reminder'
  | 'challenge_reminder'
  | 'course_upload';
export type DifficultyLevel = 'All Levels' | 'Easy' | 'Medium' | 'Hard';
export type QuestionDifficulty = 'Easy' | 'Medium' | 'Hard';
export type OptionLetter = 'A' | 'B' | 'C' | 'D';
export type MaterialCategory =
  | 'Tutorials'
  | 'Notes'
  | 'Past Questions'
  | 'Guides'
  | 'Lecture Notes'
  | 'Handouts'
  | 'Practical Guides';
export type MaterialPublicationStatus = 'published' | 'unpublished';
export type PublicationStatus = 'draft' | 'published' | 'archived';
export type QuestionPublicationStatus = 'draft' | 'published';
export type AiConnectionStatus = 'connected' | 'failed' | 'unconfigured' | 'unknown';
export type AiKeySource = 'database' | 'environment' | 'none';

export interface AiSettingsSummary {
  configured: boolean;
  source: AiKeySource;
  maskedKey: string | null;
  modelName: string;
  connectionStatus: AiConnectionStatus;
  lastTestedAt: string | null;
  lastTestMessage: string | null;
  updatedAt: string | null;
}

export interface QuestionImageItem {
  id: string;
  questionId: string;
  sortOrder: number;
  caption: string | null;
  mimeType: string;
  fileName: string;
  fileSizeBytes: number;
  url: string;
  createdAt: string;
}
export type PaymentStatus = 'pending' | 'successful' | 'failed' | 'refunded';
export type PaymentVerificationResult =
  | 'successful'
  | 'already_registered'
  | 'pending'
  | 'failed'
  | 'not_found'
  | 'awaiting_admin_review'
  | 'unauthorized_or_mismatch';
export type ReconciliationStatus = 'pending' | 'reconciled' | 'shortfall' | 'not_applicable';
export type CourseRegistrationState = 'registered' | 'pending' | 'failed' | 'not_registered';
export type ActivationSource = 'paystack' | 'admin_manual';

export interface UserPreferences {
  theme: 'light' | 'dark';
  fontSize: 'small' | 'medium' | 'large';
  soundNotifications: boolean;
  autoNextQuestion: boolean;
  showQuestionPalette: boolean;
  defaultCourseId?: string | null;
  defaultSubjectId?: string | null;
  defaultDifficulty: DifficultyLevel;
}

export interface SafeUser {
  id: string;
  fullName: string;
  email: string;
  username: string;
  registrationCode?: string | null;
  role: UserRole;
  examTarget: string;
  whatsappNumber?: string | null;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  isActive: boolean;
  accountStatus: AccountStatus;
  suspendedReason?: string | null;
  suspendedAt?: string | null;
  registeredCoursesCount?: number;
  submittedExamsCount?: number;
  preferences: UserPreferences;
  createdAt: string;
}

export interface CourseCatalogueItem {
  id: string;
  subjectId?: string | null;
  code: string;
  title: string;
  level: string;
  faculty?: string;
  department?: string;
  semester?: string;
  description: string;
  courseValue?: number;
  registrationFee: number;
  currency: string;
  publicationStatus: PublicationStatus;
  examCategory: string;
  defaultDurationMinutes: number;
  questionCount: number;
  isRegistered: boolean;
  activationSource?: ActivationSource | null;
  accessSource?: string | null;
  packageName?: string | null;
  registrationState: CourseRegistrationState;
  registeredAt: string | null;
  latestPaymentStatus: PaymentStatus | null;
  latestPaymentReference: string | null;
}

export interface RegisteredCourseItem {
  registrationId: string;
  courseId: string;
  code: string;
  title: string;
  level: string;
  faculty?: string;
  department?: string;
  semester?: string;
  description: string;
  examCategory: string;
  defaultDurationMinutes: number;
  whatsappGroupLink?: string | null;
  registrationStatus: string;
  activationSource?: ActivationSource;
  accessSource?: string;
  packageName?: string | null;
  activatedAt?: string | null;
  registeredAt: string;
  whatsappNumber?: string | null;
  paymentId: string | null;
  paymentReference: string;
  paymentStatus: PaymentStatus;
  courseValue?: number;
  amountPaid: number;
  currency: string;
  paidAt: string | null;
  questionCount: number;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  isPinned: boolean;
  isActive?: boolean;
  createdAt: string;
}

export interface ActivitySummary {
  lastAttempt: {
    id: string;
    courseId: string;
    courseCode: string;
    courseTitle: string;
    scorePercentage: number | null;
    correctCount: number | null;
    totalQuestions: number;
    submittedAt: string | null;
  } | null;
  bestScore: number | null;
  totalCompletedExams: number;
}

export interface ActiveExamSession {
  id: string;
  userId: string;
  courseId: string;
  courseTitle: string;
  courseCode: string;
  examTitle: string;
  difficultyFilter: string;
  totalQuestions: number;
  timeLimitSeconds: number;
  timeSpentSeconds: number;
  status: 'in_progress' | 'submitted' | 'abandoned';
  correctCount?: number | null;
  wrongCount?: number | null;
  unansweredCount?: number | null;
  scorePercentage?: number | null;
  startedAt: string;
  submittedAt?: string | null;
}

export interface ActiveExamQuestion {
  order: number;
  questionId: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  difficulty: QuestionDifficulty;
  topic: string;
  images?: QuestionImageItem[];
  selectedOption: OptionLetter | null;
  isMarkedForReview: boolean;
}

export interface GradedExamQuestion extends ActiveExamQuestion {
  isCorrect: boolean | null;
  correctOption: OptionLetter;
  explanation: string;
}

export interface ResultsOverview {
  kpis: {
    averageScore: number;
    examsTaken: number;
    bestScore: number;
    totalTimeSeconds: number;
  };
  trend: Array<{
    label: string;
    sessionId: string;
    courseTitle: string;
    courseCode: string;
    scorePercentage: number;
    submittedAt: string | null;
  }>;
  history: Array<{
    id: string;
    courseId: string;
    courseTitle: string;
    courseCode: string;
    examTitle: string;
    difficultyFilter: string;
    totalQuestions: number;
    correctCount: number | null;
    wrongCount: number | null;
    unansweredCount: number | null;
    scorePercentage: number | null;
    timeSpentSeconds: number;
    startedAt: string;
    submittedAt: string | null;
  }>;
}

export interface StudyMaterialItem {
  id: string;
  courseId: string | null;
  courseTitle: string | null;
  courseCode: string | null;
  courseLevel?: string | null;
  faculty?: string | null;
  department?: string | null;
  academicLevel?: string | null;
  semester?: string | null;
  title: string;
  description: string;
  category: MaterialCategory;
  fileType: 'PDF' | 'DOC' | 'IMAGE' | 'OTHER';
  fileSizeBytes: number;
  originalFilename?: string | null;
  mimeType: string;
  price: number;
  currency: string;
  publicationStatus?: MaterialPublicationStatus;
  isFree: boolean;
  isPurchased: boolean;
  purchaseStatus?: 'free' | 'payment_required' | 'pending' | 'purchased';
  pendingPaymentReference?: string | null;
  downloadCount: number;
  freeDownloadCount?: number;
  purchaseCount?: number;
  totalRevenue?: number;
  createdAt: string;
}

export interface StudyMaterialCourseSummary {
  courseId: string | null;
  code: string;
  title: string;
  level: string;
  faculty?: string;
  department?: string;
  semester?: string;
  registrationFee?: number;
  currency?: string;
  isRegistered?: boolean;
  locked?: boolean;
  materialCount: number;
  freeCount: number;
  paidCount: number;
  unlockedCount: number;
}

export interface StudentMaterialPurchaseItem {
  id: string;
  materialId: string;
  materialTitle: string;
  category: MaterialCategory;
  fileType: 'PDF' | 'DOC' | 'IMAGE' | 'OTHER';
  fileSizeBytes: number;
  materialIsActive: boolean;
  materialPublicationStatus: MaterialPublicationStatus;
  courseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  amount: number;
  currency: string;
  paymentReference: string;
  paymentStatus: PaymentStatus;
  paymentChannel: string | null;
  paidAt: string | null;
  createdAt: string;
  isCourseRegistered: boolean;
  isMaterialPublished: boolean;
  canDownload: boolean;
}

export interface AdminMaterialSalesReport {
  summary: {
    totalMaterials: number;
    publishedMaterials: number;
    unpublishedMaterials: number;
    totalSuccessfulPurchases: number;
    totalRevenue: number;
    totalFreeDownloads: number;
    totalDownloadEvents: number;
  };
  mostPurchasedMaterials: Array<{
    materialId: string;
    title: string;
    courseCode: string | null;
    courseTitle: string | null;
    category: string;
    price: number;
    purchaseCount: number;
    revenue: number;
    freeDownloads: number;
    downloadCount: number;
  }>;
  salesByCourse: Array<{
    courseId: string | null;
    courseCode: string;
    courseTitle: string;
    department: string;
    materialCount: number;
    purchaseCount: number;
    revenue: number;
    freeDownloads: number;
  }>;
  salesByDepartment: Array<{
    department: string;
    materialCount: number;
    purchaseCount: number;
    revenue: number;
    freeDownloads: number;
  }>;
  transactions: Array<{
    id: string;
    studentId: string;
    studentName: string;
    studentEmail: string;
    studentRegistrationCode: string | null;
    materialId: string;
    materialTitle: string;
    category: string;
    courseId: string | null;
    courseCode: string | null;
    courseTitle: string | null;
    department: string | null;
    amount: number;
    currency: string;
    paymentReference: string;
    paymentStatus: PaymentStatus;
    paymentChannel: string | null;
    gatewayTransactionId: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
}

export interface MaterialPaymentInitResponse {
  purchaseId: string;
  reference: string;
  authorizationUrl: string;
  accessCode: string;
  amount: number;
  currency: string;
  material: {
    id: string;
    title: string;
    fileType: string;
    category: string;
    price: number;
    currency: string;
    courseId: string | null;
    courseCode: string | null;
    courseTitle: string | null;
  };
}

export interface PaymentInitializeResponse {
  paymentId: string;
  reference: string;
  authorizationUrl: string;
  accessCode: string;
  courseValue?: number;
  amount: number;
  feeAbsorbedBy?: string;
  currency: string;
  course?: {
    id: string;
    code: string;
    title: string;
    level: string;
  };
  package?: {
    id: string;
    name: string;
    courseCount: number;
    courses: Array<{ courseId: string; code: string; title: string }>;
  };
}

export interface PaymentReceiptData {
  receiptId?: string;
  receiptNumber?: string;
  transactionReference?: string;
  verificationUrl?: string;
  qrCodeDataUrl?: string;
  paymentId: string;
  studentName: string;
  studentEmail: string;
  phoneNumber?: string | null;
  whatsappNumber: string | null;
  courseId: string;
  courseTitle: string;
  courseCode: string;
  packageId?: string | null;
  packageName?: string | null;
  paymentScope?: 'course' | 'package';
  description?: string;
  courseValue: number;
  amount?: number;
  charges?: number;
  totalPaid?: number;
  amountPaid: number;
  currency: string;
  paymentReference: string;
  paymentGateway: string;
  paymentChannel: string | null;
  gatewayTransactionId: string | null;
  paymentDate: string;
  issuedAt?: string;
  paymentStatus: 'SUCCESSFUL';
  registrationStatus: 'ACTIVE';
  whatsappGroupLink?: string | null;
  issuedBy?: string;
  website?: string;
  supportPhone?: string;
}

export interface PublicReceiptVerificationResponse {
  valid: boolean;
  status: 'verified' | 'not_found' | 'invalid_token';
  qrVerified: boolean;
  message: string;
  receipt: {
    receiptNumber: string;
    transactionReference: string;
    paymentDescription: string;
    maskedStudentName: string;
    amount: number;
    charges: number;
    totalPaid: number;
    currency: string;
    paymentGateway: string;
    paymentChannel: string | null;
    paymentDate: string;
    issuedAt: string;
    paymentStatus: 'SUCCESSFUL';
    issuedBy: string;
    website: string;
    supportPhone: string;
  } | null;
}

export interface PaymentVerifyOutcome {
  paymentType?: 'course' | 'package' | 'study_material';
  verificationResult?: PaymentVerificationResult;
  paymentStatus: PaymentStatus | 'not_found';
  alreadyProcessed: boolean;
  unlocked: boolean;
  message: string;
  payment: {
    id: string;
    studentId: string;
    courseId?: string | null;
    packageId?: string | null;
    paymentScope?: 'course' | 'package';
    materialId?: string;
    paymentReference: string;
    gateway: string;
    whatsappNumber?: string | null;
    courseValue?: string;
    totalAmountCharged?: string;
    amount: string;
    currency: string;
    gatewayFee?: string | null;
    gatewayFeeSource?: string | null;
    netSettlementAmount?: string | null;
    settlementVariance?: string | null;
    reconciliationStatus?: ReconciliationStatus;
    feeAbsorbedBy?: string;
    paymentChannel?: string | null;
    paymentStatus: PaymentStatus;
    gatewayTransactionId: string | null;
    paidAt: string | null;
    createdAt: string;
  } | null;
  registration?: {
    id: string;
    studentId: string;
    courseId?: string | null;
    packageId?: string | null;
    paymentId: string;
    whatsappNumber?: string | null;
    registrationStatus: string;
    registeredAt: string;
  } | null;
  course?: {
    id: string;
    code: string;
    title: string;
    courseValue?: string;
    registrationFee: string;
    currency: string;
    whatsappGroupLink?: string | null;
  } | null;
  package?: {
    id: string;
    name: string;
    price: string;
    currency: string;
    tutorialGroupLink?: string | null;
    courses: Array<{ id: string; code: string; title: string }>;
  } | null;
  unlockedCourses?: Array<{ id: string; code: string; title: string }>;
  material?: {
    id: string;
    title: string;
    fileType: string;
    category: string;
    price: number;
    currency: string;
    courseId: string | null;
    courseCode: string | null;
    courseTitle: string | null;
  } | null;
  receipt?: PaymentReceiptData | null;
}

export interface StudentPaymentRecord {
  id: string;
  paymentScope?: 'course' | 'package';
  courseId: string;
  packageId?: string | null;
  packageName?: string | null;
  courseCode: string;
  courseTitle: string;
  courseLevel?: string | null;
  paymentReference: string;
  gateway: string;
  whatsappNumber?: string | null;
  courseValue?: number;
  totalAmountCharged?: number;
  amount: number;
  currency: string;
  gatewayFee?: number | null;
  gatewayFeeSource?: string | null;
  netSettlementAmount?: number | null;
  settlementVariance?: number | null;
  reconciliationStatus?: ReconciliationStatus;
  feeAbsorbedBy?: string;
  paymentChannel?: string | null;
  paymentStatus: PaymentStatus;
  authorizationUrl?: string | null;
  gatewayTransactionId: string | null;
  paidAt: string | null;
  createdAt: string;
  registrationStatus?: string | null;
  registeredAt?: string | null;
  whatsappGroupLink?: string | null;
}

export interface AdminOverview {
  totalUsers: number;
  totalCourses: number;
  totalQuestions: number;
  totalActiveQuestions?: number;
  totalEasyQuestions?: number;
  totalMediumQuestions?: number;
  totalHardQuestions?: number;
  totalUncategorizedQuestions?: number;
  totalInactiveQuestions?: number;
  coursesReadyForCbt?: number;
  totalMaterials: number;
  totalSubmittedExams: number;
  totalActiveRegistrations: number;
  totalSuccessfulPayments: number;
  totalRevenueNaira: number;
  totalCourseValueNaira?: number;
  totalPaystackFeesNaira?: number;
  totalNetSettlementNaira?: number;
  totalReconciledPayments?: number;
  totalShortfallPayments?: number;
  totalRegistrationPackages?: number;
  activeRegistrationPackages?: number;
  totalActivePackageRegistrations?: number;
  totalMigratedRegistrations?: number;
  totalPackageRevenueNaira?: number;
  totalCbtAccessGrants?: number;
}

export interface AdminCourseItem {
  id: string;
  subjectId: string | null;
  code: string;
  title: string;
  level: string;
  faculty?: string;
  department?: string;
  semester?: string;
  description: string;
  courseValue?: number;
  registrationFee: number;
  currency: string;
  publicationStatus: PublicationStatus;
  examCategory: string;
  defaultDurationMinutes: number;
  whatsappGroupLink?: string | null;
  isActive: boolean;
  createdAt: string;
  questionCount: number;
  easyCount: number;
  mediumCount: number;
  hardCount: number;
  uncategorizedCount: number;
  inactiveCount: number;
  cbtReady: boolean;
  totalRegistrations: number;
  totalRevenue: number;
}

export interface CourseQuestionStatsItem {
  courseId: string;
  code: string;
  title: string;
  level: string;
  examCategory: string;
  publicationStatus: PublicationStatus;
  defaultDurationMinutes: number;
  questionCount: number;
  easyCount: number;
  mediumCount: number;
  hardCount: number;
  uncategorizedCount: number;
  inactiveCount: number;
  cbtReady: boolean;
  readinessStatus: 'ready' | 'low' | 'empty';
  readinessLabel: string;
  lastQuestionUpdatedAt: string | null;
}

export interface QuestionStatsSummary {
  totalCourses: number;
  publishedCourses: number;
  cbtReadyCourses: number;
  cbtMinRecommended: number;
  totalActiveQuestions: number;
  totalInactiveQuestions: number;
  easyCount: number;
  mediumCount: number;
  hardCount: number;
  uncategorizedCount: number;
  unassignedActiveQuestions: number;
}

export interface QuestionStatsResponse {
  summary: QuestionStatsSummary;
  courses: CourseQuestionStatsItem[];
}

export interface AdminQuestionItem {
  id: string;
  courseId: string | null;
  courseCode: string;
  courseTitle: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionLetter;
  explanation: string;
  difficulty: QuestionDifficulty;
  topic: string;
  examYear: number | null;
  isActive: boolean;
  publicationStatus?: QuestionPublicationStatus;
  aiGenerated?: boolean;
  aiRequiresImage?: boolean;
  aiImageNote?: string | null;
  aiBatchId?: string | null;
  images?: QuestionImageItem[];
  createdAt: string;
}

export interface AdminRegistrationItem {
  id: string;
  registrationScope?: 'course' | 'package';
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentRegistrationCode?: string | null;
  whatsappNumber?: string | null;
  courseId: string;
  packageId?: string | null;
  packageName?: string | null;
  packageCourseCodes?: string[];
  migrationBatchId?: string | null;
  linkedHistoricalReferences?: string | null;
  courseCode: string;
  courseTitle: string;
  paymentId: string | null;
  paymentReference: string;
  activationSource?: ActivationSource;
  registrationSource?: string | null;
  courseValue?: number;
  totalAmountCharged?: number;
  amount: number;
  currency: string;
  gatewayFee?: number | null;
  netSettlementAmount?: number | null;
  settlementVariance?: number | null;
  reconciliationStatus?: ReconciliationStatus;
  paymentChannel?: string | null;
  paymentStatus: PaymentStatus;
  registrationStatus: string;
  gateway: string;
  gatewayTransactionId: string | null;
  paidAt: string | null;
  registeredAt: string;
}

export interface AdminPaymentRecord {
  id: string;
  paymentScope?: 'course' | 'package';
  studentId: string;
  studentName: string;
  studentEmail: string;
  whatsappNumber?: string | null;
  courseId: string;
  packageId?: string | null;
  packageName?: string | null;
  packageCourseCodes?: string[];
  courseCode: string;
  courseTitle: string;
  paymentReference: string;
  gateway: string;
  courseValue?: number;
  totalAmountCharged?: number;
  amount: number;
  currency: string;
  gatewayFee?: number | null;
  gatewayFeeSource?: string | null;
  netSettlementAmount?: number | null;
  settlementVariance?: number | null;
  reconciliationStatus?: ReconciliationStatus;
  feeAbsorbedBy?: string;
  paymentChannel?: string | null;
  paymentStatus: PaymentStatus;
  gatewayTransactionId: string | null;
  gatewayResponse: Record<string, unknown>;
  paidAt: string | null;
  createdAt: string;
  registrationId: string | null;
  registrationStatus: string | null;
}

export interface StudentNotificationItem {
  id: string;
  notificationType: NotificationType;
  category?: NotificationCategoryKey | string;
  priority?: NotificationPriority;
  alarmEnabled?: boolean;
  activityStartsAt?: string | null;
  title: string;
  message: string;
  senderName: string;
  courseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  paymentId: string | null;
  actionLabel: string | null;
  actionUrl: string | null;
  createdAt: string;
  readAt: string | null;
  isRead: boolean;
}

export interface AdminNotificationRecord {
  id: string;
  recipientUserId: string;
  recipientName: string;
  recipientEmail: string;
  senderName: string;
  notificationType: NotificationType;
  title: string;
  message: string;
  courseCode: string | null;
  courseTitle: string | null;
  actionLabel: string | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface StudentExamHistoryItem {
  id: string;
  courseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  examTitle: string;
  difficultyFilter: string;
  status: string;
  totalQuestions: number;
  correctCount: number | null;
  scorePercentage: number | null;
  timeSpentSeconds: number;
  startedAt: string;
  submittedAt: string | null;
}

export interface AdminStudentProfile {
  student: SafeUser;
  packageRegistrations?: Array<{
    id: string;
    packageId: string;
    packageName: string;
    packagePrice: number;
    currency: string;
    registrationSource: PackageRegistrationSource;
    paymentId: string | null;
    paymentReference: string | null;
    amountPaid: number | null;
    migrationBatchId: string | null;
    registeredAt: string;
    courseCodes: string[];
  }>;
  coursesStatus: Array<{
    courseId: string;
    code: string;
    title: string;
    level: string;
    courseValue?: number;
    registrationFee: number;
    currency: string;
    isRegistered: boolean;
    activationSource?: ActivationSource | null;
    accessSource?: string | null;
    packageName?: string | null;
    registeredAt: string | null;
    whatsappNumber?: string | null;
    paymentStatus: PaymentStatus | null;
    paymentReference: string | null;
    amountPaid: number | null;
  }>;
  payments: StudentPaymentRecord[];
  examHistory: StudentExamHistoryItem[];
  summary: {
    totalPublishedCourses: number;
    totalCoursesRegistered: number;
    totalPackageRegistrations?: number;
    totalSuccessfulPayments: number;
    totalAmountPaid: number;
    totalSubmittedExams: number;
    outstandingCourseRegistrations: number;
  };
}

export interface SocialLinksMap {
  facebook?: string;
  twitter?: string;
  instagram?: string;
  youtube?: string;
  linkedin?: string;
  whatsapp?: string;
  tiktok?: string;
  website?: string;
}

export interface SiteBrandingData {
  siteName: string;
  tagline: string;
  siteDescription: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  logoUrl: string;
  faviconUrl: string;
  contactEmail: string;
  contactPhone: string | null;
  contactWhatsapp: string | null;
  socialLinks: SocialLinksMap;
  updatedAt: string;
}

export interface FounderProfileData {
  fullName: string;
  positionTitle: string;
  biography: string;
  founderMessage: string;
  visionStatement: string;
  missionStatement: string;
  backgroundStory: string;
  photoUrl: string | null;
  socialLinks: SocialLinksMap;
  updatedAt: string;
}

export interface PublicCourseSummary {
  id: string;
  code: string;
  title: string;
  level: string;
  description: string;
  courseValue: number;
  registrationFee: number;
  currency: string;
  examCategory: string;
  defaultDurationMinutes: number;
  questionCount: number;
}

export interface PublicSiteDataResponse {
  branding: SiteBrandingData;
  founder: FounderProfileData;
  courses: PublicCourseSummary[];
}

export interface PaymentResetPreview {
  totalPayments: number;
  successfulCount: number;
  liveSuccessfulCount: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  testCount: number;
  testAndStaleCount: number;
  linkedRegistrationsCount: number;
  activeRegistrationsCount: number;
  webhookEventsCount: number;
}

export interface PaymentBackupSummary {
  id: string;
  backupLabel: string;
  resetScope: 'manual_snapshot' | 'test_and_stale' | 'full_production_reset';
  totalPaymentsCount: number;
  successfulCount: number;
  pendingCount: number;
  failedCount: number;
  testCount: number;
  createdByName?: string | null;
  createdAt: string;
}

export type PaymentBackupRestoreMode = 'merge' | 'upsert';

export interface PaymentBackupRestoreResult {
  backupLabel: string;
  restoreMode: PaymentBackupRestoreMode;
  summary: {
    paymentsInFile: number;
    paymentsInserted: number;
    paymentsUpdated: number;
    paymentsSkippedExisting: number;
    paymentsSkippedInvalid: number;
    registrationsInserted: number;
    registrationsSkippedExisting: number;
    packageRegistrationsInserted: number;
    packageRegistrationsSkippedExisting: number;
    accessGrantsInserted: number;
    accessGrantsSkippedExisting: number;
    webhookEventsInserted: number;
    relinkedRegistrations: number;
    skippedMissingParentRefs: number;
  };
  message: string;
}

export interface AdminPaymentVerificationLog {
  id: string;
  studentId: string | null;
  studentName: string | null;
  studentEmail: string | null;
  paymentId: string | null;
  courseId: string | null;
  packageId?: string | null;
  packageName?: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  paymentReference: string;
  verificationSource: 'student_manual' | 'callback' | 'webhook' | 'admin_reverify' | 'admin_review';
  verificationResult: PaymentVerificationResult;
  paymentStatus: string | null;
  registrationStatus: string | null;
  paystackStatus: string | null;
  paystackAmountKobo: number | null;
  paystackCurrency: string | null;
  paystackCustomerEmail: string | null;
  paystackTransactionId: string | null;
  paystackPayload: Record<string, unknown>;
  reason: string;
  resolvedBy: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
}

export type EmailServiceConnectionStatus =
  | 'connected'
  | 'unconfigured'
  | 'connection_failed'
  | 'unknown';

export interface AdminEmailStatusOverview {
  emailService: {
    provider: 'Resend Transactional Email API';
    configured: boolean;
    missingVariables: string[];
    validationErrors: string[];
    apiUrl: string | null;
    apiKeyMasked: string | null;
    fromEmail: string | null;
    replyToEmail?: string | null;
    appBaseUrl: string;
    connectionStatus: EmailServiceConnectionStatus;
    lastCheckedAt: string | null;
    lastError: string | null;
  };
  delivery: {
    totalAcceptedQueued: number;
    totalDeliveredConfirmed: number;
    totalSent: number;
    totalFailed: number;
    totalSkippedUnconfigured: number;
    lastSuccessfulAttemptAt: string | null;
    lastDeliveredConfirmedAt: string | null;
    lastFailedAttemptAt: string | null;
    lastFailureReason: string | null;
    recentLogs: Array<{
      id: string;
      recipientEmail: string;
      emailType: string;
      subject: string;
      deliveryStatus: string;
      messageId: string | null;
      providerMessageUuid: string | null;
      providerStatus: string | null;
      errorMessage: string | null;
      createdAt: string;
    }>;
  };
  verificationStats: {
    totalUsers: number;
    verifiedUsers: number;
    unverifiedUsers: number;
    activePendingTokens: number;
    totalVerificationsCompleted: number;
  };
  passwordRecoveryStats: {
    requestsLast24h: number;
    requestsTotal: number;
    completedResetsTotal: number;
    activePendingTokens: number;
    expiredOrInvalidatedTokens: number;
  };
}

export interface Gst111CourseInfo {
  id: string;
  code: string;
  title: string;
  level: string;
  registrationFee: number;
  currency: string;
  publicationStatus: string;
  isActive: boolean;
}

export interface Gst111StudentStatusItem {
  studentId: string;
  registrationCode: string;
  fullName: string;
  email: string;
  username: string;
  whatsappNumber: string | null;
  accountStatus: AccountStatus;
  isActive: boolean;
  joinedAt: string;
  gst111Status: 'active' | 'locked';
  activationSource: 'admin_manual' | 'paystack' | 'none';
  subscriptionLabel: string;
  paymentStatusLabel: string;
  registrationId: string | null;
  activatedAt: string | null;
  deactivatedAt: string | null;
  lastActionByName: string | null;
  lastActionByEmail: string | null;
  lastActionAt: string | null;
  lastActionNote: string | null;
  historyCount: number;
}

export interface Gst111ActivationHistoryItem {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentRegistrationCode: string | null;
  courseId: string;
  courseCode: string;
  registrationId: string | null;
  action: 'activated' | 'deactivated';
  previousStatus: string;
  nextStatus: string;
  adminUserId: string | null;
  adminName: string;
  adminEmail: string;
  reason: string | null;
  createdAt: string;
}

export interface Gst111StudentsResponse {
  gst111Course: Gst111CourseInfo | null;
  students: Gst111StudentStatusItem[];
  recentHistory: Gst111ActivationHistoryItem[];
  stats: {
    totalStudents: number;
    activeSubscriptions: number;
    adminActivatedCount: number;
    paystackActivatedCount: number;
    lockedCount: number;
  };
}

export type RewardChallengeDisplayStatus =
  | 'Upcoming'
  | 'Active'
  | 'Examination in Progress'
  | 'Examination Completed'
  | 'Winner Announced'
  | 'Challenge Closed';

export type RewardChallengeLifecycleStatus = 'draft' | 'active' | 'closed' | 'deactivated';
export type RewardChallengeSelectionMode = 'random' | 'ordered';
export type RewardChallengePaymentStatus =
  | 'payment_pending'
  | 'payment_processing'
  | 'payment_completed';

export interface RewardChallengeSettingsData {
  timezone: string;
  challengeOpenAt: string;
  examStartAt: string;
  examEndAt: string;
  durationMinutes: number;
  questionCount: number;
  selectionMode: RewardChallengeSelectionMode;
  winnerAnnouncementAt: string;
  challengeCloseAt: string | null;
  examFinalizedAt: string | null;
  winnerAnnouncedAt: string | null;
}

export interface RewardChallengeWinnerPublic {
  id: string;
  challengeId: string;
  studentId: string;
  position: number;
  studentName: string;
  studentRegistrationCode?: string | null;
  score: number;
  totalQuestions: number;
  percentage: number;
  completionTimeSeconds: number;
  rewardAmount: number;
  rewardCurrency: string;
  announcedAt: string;
  isCurrentUserWinner?: boolean;
}

export interface RewardChallengeBankDetailsData {
  id: string;
  challengeId: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  editLocked: boolean;
  correctionNote: string | null;
  submittedAt: string;
  updatedAt: string;
}

export interface RewardChallengePaymentData {
  id: string;
  challengeId: string;
  challengeTitle?: string;
  winnerId: string;
  studentId: string;
  studentName?: string;
  studentRegistrationCode?: string | null;
  score?: number;
  totalQuestions?: number;
  position?: number;
  bankName?: string | null;
  accountNumber?: string | null;
  accountName?: string | null;
  bankSubmittedAt?: string | null;
  rewardAmount: number;
  currency: string;
  paymentStatus: RewardChallengePaymentStatus;
  paidByAdminName: string | null;
  paidByAdminEmail: string | null;
  paidAt: string | null;
  paymentReference: string | null;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RewardChallengeAttemptSummary {
  id: string;
  status: 'in_progress' | 'submitted' | 'auto_submitted';
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  completionSeconds: number | null;
  totalQuestions: number;
  durationSeconds: number;
  submissionSource: string | null;
}

export interface RewardChallengeResultSummary {
  id: string;
  totalQuestions: number;
  correctAnswers: number;
  wrongAnswers: number;
  unansweredQuestions: number;
  score: number;
  percentage: number;
  completionTimeSeconds: number;
  submittedAt: string;
  isFinalized: boolean;
  position: number | null;
}

export interface RewardChallengeSummary {
  id: string;
  title: string;
  description: string;
  isActive: boolean;
  isFeatured: boolean;
  lifecycleStatus: RewardChallengeLifecycleStatus;
  displayStatus: RewardChallengeDisplayStatus;
  rewardAmount: number;
  rewardCurrency: string;
  uploadedQuestionCount: number;
  publishedQuestionCount: number;
  participantCount: number;
  submittedCount: number;
  settings: RewardChallengeSettingsData;
  canStartExam: boolean;
  canJoinWaitingRoom: boolean;
  unavailableReason: string | null;
  hasWinner: boolean;
  winner: RewardChallengeWinnerPublic | null;
  noValidParticipants: boolean;
  serverNow: string;
  myParticipation: {
    joined: boolean;
    attempt: RewardChallengeAttemptSummary | null;
    result: RewardChallengeResultSummary | null;
    isWinner: boolean;
    myBankDetails: RewardChallengeBankDetailsData | null;
    myPayment: RewardChallengePaymentData | null;
  };
}

export interface RewardChallengeExamQuestion {
  order: number;
  questionId: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  subjectCategory: string;
  selectedOption: OptionLetter | null;
  isMarkedForReview: boolean;
}

export interface RewardChallengeGradedQuestion extends RewardChallengeExamQuestion {
  correctOption: OptionLetter;
  explanation: string;
  isCorrect: boolean | null;
}

export interface RewardChallengeAttemptPayload {
  challenge: RewardChallengeSummary;
  attempt: RewardChallengeAttemptSummary;
  remainingSeconds: number;
  serverNow: string;
  questions: RewardChallengeExamQuestion[] | RewardChallengeGradedQuestion[];
  answersRevealed: boolean;
  result: RewardChallengeResultSummary | null;
}

export interface RewardChallengeLeaderboardEntry {
  position: number;
  studentId: string;
  studentName: string;
  score: number;
  totalQuestions: number;
  percentage: number;
  completionTimeSeconds: number;
  submittedAt: string;
  isFinal: boolean;
  isCurrentUser: boolean;
}

export interface RewardChallengeLeaderboardResponse {
  challengeId: string;
  challengeTitle: string;
  displayStatus: RewardChallengeDisplayStatus;
  isFinal: boolean;
  winnerAnnouncementAt: string;
  winnerAnnouncedAt: string | null;
  winner: RewardChallengeWinnerPublic | null;
  myRank: RewardChallengeLeaderboardEntry | null;
  entries: RewardChallengeLeaderboardEntry[];
  serverNow: string;
}

export interface RewardChallengeAdminOverview {
  totalRegisteredStudents: number;
  totalParticipants: number;
  totalSubmittedExaminations: number;
  totalCompletedExaminations: number;
  currentStatus: RewardChallengeDisplayStatus;
  lifecycleStatus: RewardChallengeLifecycleStatus;
  scheduledExamStartAt: string;
  scheduledExamEndAt: string;
  uploadedQuestionsCount: number;
  publishedQuestionsCount: number;
  winnerAnnouncementStatus: string;
  rewardPaymentStatus: string;
}

export interface RewardChallengeAdminQuestion {
  id: string;
  challengeId: string;
  sortOrder: number;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionLetter;
  explanation: string;
  subjectCategory: string;
  publicationStatus: QuestionPublicationStatus;
  sourceType: 'manual' | 'bulk_upload' | 'ai_generated';
  createdAt: string;
}

export interface RewardChallengeAiDraftQuestion {
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionLetter;
  explanation: string;
  subjectCategory: string;
}

export interface RewardChallengeAdminParticipantItem {
  participantId: string;
  studentId: string;
  fullName: string;
  email: string;
  registrationCode: string | null;
  status: 'joined' | 'in_progress' | 'completed';
  joinedAt: string;
  attemptStatus: 'not_started' | 'in_progress' | 'submitted' | 'auto_submitted';
  startedAt: string | null;
  submittedAt: string | null;
  completionTimeSeconds: number | null;
  score: number | null;
  totalQuestions: number | null;
  percentage: number | null;
}

export interface RewardChallengeStudentHistoryItem {
  challengeId: string;
  challengeTitle: string;
  rewardAmount: number;
  rewardCurrency: string;
  attemptId: string;
  status: string;
  submittedAt: string | null;
  score: number | null;
  totalQuestions: number;
  percentage: number | null;
  completionTimeSeconds: number | null;
  position: number | null;
  isWinner: boolean;
  paymentStatus: RewardChallengePaymentStatus | null;
  paidAt: string | null;
  paymentReference: string | null;
}

export interface RewardChallengeAdminWinnerPayment {
  id: string;
  challengeId: string;
  winnerId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentRegistrationCode: string | null;
  score: number;
  totalQuestions: number;
  percentage: number;
  completionTimeSeconds: number;
  bankName: string | null;
  accountNumber: string | null;
  accountName: string | null;
  correctionNote: string | null;
  bankSubmittedAt: string | null;
  rewardAmount: number;
  currency: string;
  paymentStatus: RewardChallengePaymentStatus;
  paidByAdminName: string | null;
  paidByAdminEmail: string | null;
  paidAt: string | null;
  paymentReference: string | null;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PackageStatus = 'active' | 'inactive';
export type PackageRegistrationSource =
  | 'package_payment'
  | 'historical_migration'
  | 'manual_admin_grant';
export type MigrationMatchMode = 'any' | 'all';
export type MigrationLogMode = MigrationMatchMode | 'edit' | 'merge';

export interface PackageCourseSummary {
  id: string;
  code: string;
  title: string;
  level: string;
  questionCount: number;
  cbtReady: boolean;
  sortOrder: number;
}

export interface DuplicateOverlapCourse {
  courseId: string;
  code: string;
  title: string;
  accessSource: string;
}

export interface StudentRegistrationPackageItem {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  courses: PackageCourseSummary[];
  courseCount: number;
  isRegistered: boolean;
  registrationId: string | null;
  registrationSource: PackageRegistrationSource | null;
  registeredAt: string | null;
  tutorialGroupLink: string | null;
  overlappingCourses: DuplicateOverlapCourse[];
  canPurchase: boolean;
}

export interface RegistrationPackageAdminItem {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  tutorialGroupLink: string | null;
  status: PackageStatus;
  courses: PackageCourseSummary[];
  courseCount: number;
  registeredStudentsCount: number;
  migratedStudentsCount: number;
  paidStudentsCount: number;
  totalRevenueNaira: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudentPackageRegistrationItem {
  id: string;
  packageId: string;
  packageName: string;
  packageDescription: string;
  packagePrice: number;
  currency: string;
  registrationSource: PackageRegistrationSource;
  paymentStatusLabel: string;
  paymentId: string | null;
  paymentReference: string | null;
  amountPaid: number | null;
  paidAt: string | null;
  registeredAt: string;
  cbtAccessStatus: 'unlocked' | 'partial';
  tutorialGroupLink: string | null;
  courses: Array<{
    courseId: string;
    code: string;
    title: string;
    level: string;
    accessUnlocked: boolean;
  }>;
}

export interface StudentLegacyRegistrationItem {
  id: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  courseLevel: string;
  activationSource: string;
  paymentId: string | null;
  paymentReference: string | null;
  amountPaid: number | null;
  currency: string;
  tutorialGroupLink: string | null;
  registeredAt: string;
}

export interface StudentRegistrationsResponse {
  packageRegistrations: StudentPackageRegistrationItem[];
  legacyRegistrations: StudentLegacyRegistrationItem[];
  unlockedCourseCount: number;
}

export interface MigrationMatchedCourseProof {
  courseId: string;
  code: string;
  title: string;
  paymentReference: string | null;
  amountPaid: number | null;
  paidAt: string | null;
}

export interface MigrationCandidateStudent {
  studentId: string;
  fullName: string;
  email: string;
  registrationCode: string | null;
  whatsappNumber: string | null;
  matchedCourses: MigrationMatchedCourseProof[];
  matchedCourseCount: number;
  alreadyMigratedPackage: boolean;
  existingPackageSource: string | null;
  newCoursesToUnlock: Array<{ id: string; code: string; title: string }>;
  alreadyUnlockedCourses: Array<{ id: string; code: string; title: string }>;
}

export interface MigrationPreviewResponse {
  package: {
    id: string;
    name: string;
    status: PackageStatus;
    courses: Array<{ id: string; code: string; title: string }>;
  };
  matchMode: MigrationMatchMode;
  selectedCourseIds: string[];
  candidates: MigrationCandidateStudent[];
  summary: {
    totalMatched: number;
    eligibleToGrant: number;
    alreadyMigrated: number;
    totalNewCbtsToUnlock: number;
  };
}

export interface MigrationGrantResponse {
  batchId: string;
  packageId: string;
  packageName: string;
  matchMode: MigrationMatchMode;
  matchedStudentsCount: number;
  migratedStudentsCount: number;
  skippedStudentsCount: number;
  grantedCbtCount: number;
  message: string;
}

export interface StudentMigrationLogItem {
  id: string;
  batchId: string;
  packageId: string;
  packageName: string;
  adminUserId: string | null;
  adminName: string | null;
  matchMode: MigrationLogMode;
  selectedCourseIds: string[];
  matchedStudentsCount: number;
  migratedStudentsCount: number;
  skippedStudentsCount: number;
  grantedCbtCount: number;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AdminRegistrationReportRecord {
  studentId: string;
  fullName: string;
  email: string;
  registrationCode: string | null;
  whatsappNumber: string | null;
  packages: Array<{
    registrationId?: string;
    packageId: string;
    packageName: string;
    source: string;
    registeredAt: string;
  }>;
  unlockedCoursesCount: number;
  unlockedCourseCodes: string[];
  successfulPaymentsCount: number;
  pendingPaymentsCount: number;
  historicalVerifiedCount: number;
  migrationStatus: string;
  latestPaymentId?: string | null;
  latestPaymentReference?: string | null;
  latestMigrationBatchId?: string | null;
  latestActivityAt: string;
}

export interface AdminRegistrationReportsResponse {
  metrics: {
    totalPackages: number;
    activePackages: number;
    totalRegisteredStudents: number;
    successfulPayments: number;
    pendingPayments: number;
    migratedAccounts: number;
    totalCbtAccessGrants: number;
    studentsAwaitingMigration: number;
  };
  records: AdminRegistrationReportRecord[];
}

export interface StudentMigrationEditDetail {
  student: {
    id: string;
    fullName: string;
    email: string;
    username: string;
    registrationCode: string | null;
    whatsappNumber: string | null;
  };
  packageRegistrations: Array<{
    id: string;
    packageId: string;
    packageName: string;
    registrationSource: PackageRegistrationSource;
    status: 'active' | 'revoked';
    migrationBatchId: string | null;
    notes: string | null;
    paymentId: string | null;
    paymentReference: string | null;
    registeredAt: string;
    packageCourseIds: string[];
    packageCourseCodes: string[];
  }>;
  activeGrants: Array<{
    id: string;
    courseId: string;
    courseCode: string;
    courseTitle: string;
    accessSource: string;
    packageId: string | null;
    packageName: string | null;
    packageRegistrationId: string | null;
    grantNote: string | null;
    grantedAt: string;
  }>;
  unlockedCourseIds: string[];
  legacyPaidCourseIds: string[];
}

export interface EditStudentMigrationResponse {
  batchId: string;
  details: StudentMigrationEditDetail;
  addedCount: number;
  revokedCount: number;
  message: string;
}

export interface MergeMigrationCandidate {
  studentId: string;
  fullName: string;
  email: string;
  registrationCode: string | null;
  sourcePackages: Array<{
    registrationId?: string;
    packageId: string;
    packageName: string;
    registrationSource: string;
  }>;
  existingUnlockedCourses: Array<{ id: string; code: string; title: string }>;
  newCoursesToUnlock: Array<{ id: string; code: string; title: string }>;
  alreadyHasTargetPackage: boolean;
}

export interface MergeMigrationPreviewResponse {
  sourcePackages: Array<{ id: string; name: string }>;
  targetPackage: {
    id: string;
    name: string;
    status: PackageStatus;
    courses: Array<{ id: string; code: string; title: string }>;
  };
  candidates: MergeMigrationCandidate[];
  summary: {
    totalStudents: number;
    totalNewCoursesToUnlock: number;
  };
}

export interface MergeMigrationExecuteResponse {
  batchId: string;
  targetPackageId: string;
  targetPackageName: string;
  mergedStudentsCount: number;
  grantedCbtCount: number;
  relinkedGrantsCount: number;
  revokedSourceRegsCount: number;
  deletedSourcePackagesCount?: number;
  message: string;
}

export interface PackageDeletePreview {
  package: {
    id: string;
    name: string;
    status: string;
    price: number;
    currency: string;
  };
  dependencies: {
    attachedCoursesCount: number;
    activeRegistrationsCount: number;
    revokedRegistrationsCount: number;
    paymentsCount: number;
    activeAccessGrantsCount: number;
    totalAccessGrantsCount: number;
    migrationLogsCount: number;
  };
  canSafeDelete: boolean;
}

export interface PackageDeleteResult {
  deletedId: string;
  name: string;
  mode: 'safe' | 'merge' | 'force';
  targetPackageId?: string | null;
  targetPackageName?: string | null;
  summary: {
    registrationsMoved: number;
    registrationsConsolidated: number;
    registrationsDeleted: number;
    grantsMoved: number;
    grantsDeleted: number;
    grantsDetached: number;
    paymentsMoved: number;
    paymentsDetached: number;
    migrationLogsMoved: number;
    migrationLogsDeleted: number;
  };
  message: string;
}

export interface DeletePackageRegistrationResult {
  deletedRegistrationId: string;
  studentId: string;
  studentName: string;
  packageId: string;
  packageName: string;
  grantsDeleted: number;
  grantsDetached: number;
  message: string;
}

export interface DeleteStudentMigrationRecordsResult {
  studentId: string;
  studentName: string;
  registrationsDeleted: number;
  grantsDeleted: number;
  message: string;
}

export interface DeleteMigrationBatchResult {
  batchId: string;
  logsDeleted: number;
  registrationsRolledBack: number;
  grantsRolledBack: number;
  message: string;
}

export interface DeleteMergedSuspendedStudentsResult {
  deletedCount: number;
  anonymizedPaymentsCount: number;
  deletedUsers: Array<{
    id: string;
    fullName: string;
    email: string;
    registrationCode: string | null;
  }>;
  message: string;
}

export interface SuperAdminStudentCredentialMatch {
  studentId: string;
  fullName: string;
  username: string;
  email: string;
  registrationCode: string | null;
  whatsappNumber: string | null;
  accountStatus: 'active' | 'suspended';
  emailVerified: boolean;
  hasSavedPassword: boolean;
  savedPassword: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminBankTransferApprovePayload {
  studentId: string;
  scope: 'package' | 'course';
  packageId?: string | null;
  courseId?: string | null;
  transactionReference: string;
  sessionId?: string | null;
  amountNaira: number;
  senderDetails?: string | null;
  recipientDetails?: string | null;
  paidAt?: string | null;
  adminNote?: string | null;
}

export interface AdminBankTransferApproveResponse {
  paymentId: string;
  paymentReference: string;
  scope: 'package' | 'course';
  studentName: string;
  targetLabel: string;
  unlockedCourseCount: number;
  receipt: PaymentReceiptData | null;
  message: string;
}

export interface CourseMergePreviewItem {
  id: string;
  code: string;
  title: string;
  level: string;
  questionCount: number;
  activeRegistrationsCount: number;
  totalRegistrationsCount: number;
  activeGrantsCount: number;
  paymentsCount: number;
  packagesCount: number;
  examSessionsCount: number;
  studyMaterialsCount: number;
}

export interface CourseMergePreviewResult {
  targetCourse: {
    id: string;
    code: string;
    title: string;
    level: string;
  };
  sourceCourses: CourseMergePreviewItem[];
  totals: {
    questions: number;
    registrations: number;
    activeRegistrations: number;
    grants: number;
    activeGrants: number;
    payments: number;
    packages: number;
    examSessions: number;
    studyMaterials: number;
    conflictingStudentsCount: number;
  };
}

export interface CourseMergeResult {
  targetCourse: {
    id: string;
    code: string;
    title: string;
  };
  sourceCourses: Array<{
    id: string;
    code: string;
    title: string;
  }>;
  deletedSourceCourses: boolean;
  summary: {
    questionsMoved: number;
    paymentsMoved: number;
    registrationsMoved: number;
    registrationsConsolidated: number;
    grantsMoved: number;
    grantsConsolidated: number;
    packageLinksMoved: number;
    examSessionsMoved: number;
    studyMaterialsMoved: number;
    verificationLogsMoved: number;
    notificationsMoved: number;
    sourceCoursesDeleted: number;
  };
  message: string;
}

export interface CourseForceDeleteResult {
  deletedId: string;
  code: string;
  title: string;
  mode: 'safe' | 'force';
  summary: {
    questionsDeleted: number;
    registrationsDeleted: number;
    grantsDeleted: number;
    packageLinksDeleted: number;
    examSessionsDeleted: number;
    paymentsDetached: number;
    studyMaterialsDetached: number;
  };
  message: string;
}

export type StudentMergeAfterAction = 'delete' | 'suspend';

export interface StudentMergePreviewAccount {
  id: string;
  fullName: string;
  email: string;
  username: string;
  registrationCode: string | null;
  whatsappNumber: string | null;
  role: string;
  isActive: boolean;
  accountStatus: string;
  paymentsCount: number;
  successfulPaymentsCount: number;
  activeCourseRegistrationsCount: number;
  activePackageRegistrationsCount: number;
  activeCbtGrantsCount: number;
  examSessionsCount: number;
  materialPurchasesCount: number;
  rewardChallengesCount: number;
}

export interface StudentMergePreviewResult {
  targetStudent: StudentMergePreviewAccount;
  sourceStudents: StudentMergePreviewAccount[];
  totals: {
    payments: number;
    successfulPayments: number;
    activeCourseRegistrations: number;
    activePackageRegistrations: number;
    activeCbtGrants: number;
    examSessions: number;
    materialPurchases: number;
    rewardChallenges: number;
  };
  warnings: string[];
}

export interface StudentMergeResult {
  targetStudent: {
    id: string;
    fullName: string;
    email: string;
    username: string;
    registrationCode: string | null;
  };
  sourceStudents: Array<{
    id: string;
    fullName: string;
    email: string;
    username: string;
    registrationCode: string | null;
  }>;
  afterMergeAction: StudentMergeAfterAction;
  summary: {
    paymentsMoved: number;
    courseRegistrationsMoved: number;
    courseRegistrationsConsolidated: number;
    packageRegistrationsMoved: number;
    packageRegistrationsConsolidated: number;
    grantsMoved: number;
    grantsConsolidated: number;
    examSessionsMoved: number;
    materialPurchasesMoved: number;
    materialPurchasesConsolidated: number;
    notificationsMoved: number;
    rewardChallengesMoved: number;
    sourceAccountsAffected: number;
  };
  message: string;
}

export type NotificationCategoryKey =
  | 'announcements'
  | 'urgent'
  | 'tutorial_reminders'
  | 'challenge_reminders'
  | 'course_uploads'
  | 'payment_confirmations';

export type NotificationPriority = 'normal' | 'high' | 'urgent';

export interface NotificationCategoryPreferences {
  announcements: boolean;
  urgent: boolean;
  tutorial_reminders: boolean;
  challenge_reminders: boolean;
  course_uploads: boolean;
  payment_confirmations: boolean;
}

export interface StudentNotificationPreferences {
  userId: string;
  pushEnabled: boolean;
  alarmEnabled: boolean;
  categories: NotificationCategoryPreferences;
  timezone: string;
  updatedAt: string;
}

export interface PushConfigSummary {
  fcmServerConfigured: boolean;
  vapidKeyConfigured: boolean;
  pushReady: boolean;
  vapidKey: string | null;
  firebaseConfig: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
    measurementId?: string;
  } | null;
}

export interface RegisteredPushDeviceItem {
  id: string;
  deviceLabel: string;
  browserName: string | null;
  platform: string | null;
  isActive: boolean;
  failureCount: number;
  lastError: string | null;
  lastSeenAt: string;
  lastSuccessAt: string | null;
  createdAt: string;
}

export interface PendingAlarmItem {
  notificationId: string;
  title: string;
  message: string;
  category: string;
  priority: NotificationPriority;
  actionLabel: string | null;
  actionUrl: string | null;
  activityStartsAt: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  senderName: string;
  createdAt: string;
}

export interface FcmSettingsSummary {
  fcmServerConfigured: boolean;
  vapidKeyConfigured: boolean;
  pushReady: boolean;
  serviceAccountSource: 'database' | 'environment' | 'none';
  vapidSource: 'database' | 'environment' | 'none';
  projectId: string | null;
  expectedProjectId: string | null;
  projectIdMismatch: boolean;
  maskedClientEmail: string | null;
  maskedVapidKey: string | null;
  connectionStatus: 'connected' | 'failed' | 'unconfigured' | 'unknown';
  lastTestedAt: string | null;
  lastTestMessage: string | null;
  updatedAt: string | null;
  missingItems: string[];
}

export interface AdminNotificationCenterOverview {
  pushConfig: {
    fcmServerConfigured: boolean;
    vapidKeyConfigured: boolean;
    pushReady: boolean;
    missingEnvVars: string[];
    projectId: string | null;
  };
  fcmSettings?: FcmSettingsSummary;
  stats: {
    activeDevices: number;
    uniquePushUsers: number;
    disabledDevices: number;
    totalJobs: number;
    pendingJobs: number;
    sentJobs: number;
    partialJobs: number;
    failedJobs: number;
    cancelledJobs: number;
    totalPushSent: number;
    totalPushFailed: number;
    totalInAppSent: number;
    totalNotifications: number;
    readNotifications: number;
    scheduledTutorials: number;
  };
}

export interface AdminScheduledNotificationJob {
  id: string;
  sourceType: string;
  sourceId: string | null;
  reminderOffset: string;
  category: NotificationCategoryKey | string;
  priority: NotificationPriority;
  alarmEnabled: boolean;
  title: string;
  message: string;
  targetScope: 'all_students' | 'selected_students' | 'course_registered';
  targetCourseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  timezone: string;
  activityStartsAt: string | null;
  scheduledFor: string;
  status: 'pending' | 'processing' | 'sent' | 'partial' | 'failed' | 'cancelled';
  retryCount: number;
  maxRetries: number;
  totalRecipients: number;
  pushSentCount: number;
  pushFailedCount: number;
  inAppSentCount: number;
  lastError: string | null;
  processedAt: string | null;
  createdAt: string;
}

export interface AdminTutorialScheduleItem {
  id: string;
  title: string;
  description: string;
  courseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  meetingLink: string | null;
  venue: string | null;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  targetScope: 'all_students' | 'course_registered';
  status: 'scheduled' | 'cancelled' | 'completed';
  scheduleVersion: number;
  pendingReminders: number;
  sentReminders: number;
  createdAt: string;
  updatedAt: string;
}

