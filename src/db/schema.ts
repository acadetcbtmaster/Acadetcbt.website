import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export interface UserPreferences {
  theme: 'light' | 'dark';
  fontSize: 'small' | 'medium' | 'large';
  soundNotifications: boolean;
  autoNextQuestion: boolean;
  showQuestionPalette: boolean;
  defaultCourseId?: string | null;
  defaultSubjectId?: string | null;
  defaultDifficulty: 'All Levels' | 'Easy' | 'Medium' | 'Hard';
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'light',
  fontSize: 'medium',
  soundNotifications: true,
  autoNextQuestion: false,
  showQuestionPalette: true,
  defaultCourseId: null,
  defaultSubjectId: null,
  defaultDifficulty: 'All Levels',
};

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull(),
    username: text('username').notNull(),
    registrationCode: text('registration_code'),
    passwordHash: text('password_hash').notNull(),
    encryptedPassword: text('encrypted_password'),
    role: text('role').notNull().default('student'),
    examTarget: text('exam_target').notNull().default('Acadet CBT Examination'),
    whatsappNumber: text('whatsapp_number'),
    emailVerified: boolean('email_verified').notNull().default(false),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    sessionVersion: integer('session_version').notNull().default(1),
    isActive: boolean('is_active').notNull().default(true),
    accountStatus: text('account_status').notNull().default('active'),
    suspendedReason: text('suspended_reason'),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    suspendedBy: uuid('suspended_by'),
    preferences: jsonb('preferences')
      .$type<UserPreferences>()
      .notNull()
      .default(DEFAULT_USER_PREFERENCES),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_email_unique_idx').on(table.email),
    uniqueIndex('users_username_unique_idx').on(table.username),
    uniqueIndex('users_registration_code_unique_idx').on(table.registrationCode),
    index('users_role_idx').on(table.role),
    index('users_account_status_idx').on(table.accountStatus, table.isActive),
    index('users_email_verified_idx').on(table.emailVerified, table.isActive),
    check('users_role_check', sql`${table.role} IN ('student', 'admin', 'super_admin')`),
    check('users_account_status_check', sql`${table.accountStatus} IN ('active', 'suspended')`),
  ]
);

// Legacy table kept for safe relational compatibility
export const subjects = pgTable(
  'subjects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    code: text('code').notNull(),
    examCategory: text('exam_category').notNull().default('Acadet CBT Examination'),
    description: text('description').notNull().default(''),
    defaultDurationMinutes: integer('default_duration_minutes').notNull().default(90),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('subjects_slug_unique_idx').on(table.slug),
    uniqueIndex('subjects_code_unique_idx').on(table.code),
    index('subjects_active_idx').on(table.isActive),
  ]
);

export const courses = pgTable(
  'courses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subjectId: uuid('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    code: text('code').notNull(),
    title: text('title').notNull(),
    level: text('level').notNull().default('100 Level'),
    faculty: text('faculty').notNull().default('General'),
    department: text('department').notNull().default('General'),
    semester: text('semester').notNull().default('First Semester'),
    description: text('description').notNull().default(''),
    courseValue: numeric('course_value', { precision: 12, scale: 2 })
      .notNull()
      .default('2300.00'),
    registrationFee: numeric('registration_fee', { precision: 12, scale: 2 })
      .notNull()
      .default('2350.00'),
    currency: text('currency').notNull().default('NGN'),
    publicationStatus: text('publication_status').notNull().default('published'),
    examCategory: text('exam_category').notNull().default('Acadet CBT Examination'),
    defaultDurationMinutes: integer('default_duration_minutes').notNull().default(60),
    whatsappGroupLink: text('whatsapp_group_link'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('courses_code_unique_idx').on(sql`LOWER(${table.code})`),
    index('courses_subject_idx').on(table.subjectId),
    index('courses_publication_status_idx').on(table.publicationStatus, table.isActive),
    check(
      'courses_publication_status_check',
      sql`${table.publicationStatus} IN ('draft', 'published', 'archived')`
    ),
    check('courses_registration_fee_check', sql`${table.registrationFee} >= 0`),
    check('courses_course_value_check', sql`${table.courseValue} >= 0`),
  ]
);

export const questions = pgTable(
  'questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subjectId: uuid('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'cascade' }),
    questionText: text('question_text').notNull(),
    optionA: text('option_a').notNull(),
    optionB: text('option_b').notNull(),
    optionC: text('option_c').notNull(),
    optionD: text('option_d').notNull(),
    correctOption: text('correct_option').notNull(),
    explanation: text('explanation').notNull().default(''),
    difficulty: text('difficulty').notNull().default('Medium'),
    topic: text('topic').notNull().default('General'),
    examYear: integer('exam_year'),
    isActive: boolean('is_active').notNull().default(true),
    publicationStatus: text('publication_status').notNull().default('published'),
    aiGenerated: boolean('ai_generated').notNull().default(false),
    aiRequiresImage: boolean('ai_requires_image').notNull().default(false),
    aiImageNote: text('ai_image_note'),
    aiBatchId: uuid('ai_batch_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('questions_subject_difficulty_idx').on(table.subjectId, table.difficulty, table.isActive),
    index('questions_course_idx').on(table.courseId),
    index('questions_course_pub_diff_active_idx').on(
      table.courseId,
      table.publicationStatus,
      table.difficulty,
      table.isActive
    ),
    check('questions_correct_option_check', sql`${table.correctOption} IN ('A', 'B', 'C', 'D')`),
    check('questions_difficulty_check', sql`${table.difficulty} IN ('Easy', 'Medium', 'Hard')`),
    check(
      'questions_publication_status_check',
      sql`${table.publicationStatus} IN ('draft', 'published')`
    ),
  ]
);

export const questionImages = pgTable(
  'question_images',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    caption: text('caption'),
    mimeType: text('mime_type').notNull(),
    fileName: text('file_name').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    storageBackend: text('storage_backend').notNull().default('postgres'),
    objectKey: text('object_key'),
    imageData: bytea('image_data'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('question_images_question_order_idx').on(
      table.questionId,
      table.sortOrder,
      table.createdAt
    ),
    check(
      'question_images_storage_backend_check',
      sql`${table.storageBackend} IN ('s3', 'postgres')`
    ),
    check(
      'question_images_mime_check',
      sql`${table.mimeType} IN ('image/jpeg', 'image/jpg', 'image/png', 'image/webp')`
    ),
  ]
);

export const aiProviderSettings = pgTable(
  'ai_provider_settings',
  {
    id: text('id').primaryKey().default('default'),
    providerName: text('provider_name').notNull().default('gemini'),
    encryptedApiKey: text('encrypted_api_key'),
    keyHint: text('key_hint'),
    modelName: text('model_name').notNull().default('gemini-4-hydrogen'),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastTestStatus: text('last_test_status').notNull().default('unknown'),
    lastTestMessage: text('last_test_message'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'ai_provider_settings_test_status_check',
      sql`${table.lastTestStatus} IN ('unknown', 'connected', 'failed', 'unconfigured')`
    ),
  ]
);

export const examSessions = pgTable(
  'exam_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'restrict' }),
    examTitle: text('exam_title').notNull().default('Acadet CBT Examination'),
    difficultyFilter: text('difficulty_filter').notNull().default('All Levels'),
    totalQuestions: integer('total_questions').notNull(),
    timeLimitSeconds: integer('time_limit_seconds').notNull(),
    timeSpentSeconds: integer('time_spent_seconds').notNull().default(0),
    status: text('status').notNull().default('in_progress'),
    correctCount: integer('correct_count'),
    wrongCount: integer('wrong_count'),
    unansweredCount: integer('unanswered_count'),
    scorePercentage: integer('score_percentage'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
  },
  (table) => [
    index('exam_sessions_user_status_idx').on(table.userId, table.status, table.startedAt),
    index('exam_sessions_subject_idx').on(table.subjectId),
    index('exam_sessions_course_idx').on(table.courseId),
    check(
      'exam_sessions_status_check',
      sql`${table.status} IN ('in_progress', 'submitted', 'abandoned')`
    ),
  ]
);

export const examSessionQuestions = pgTable(
  'exam_session_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => examSessions.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'restrict' }),
    questionOrder: integer('question_order').notNull(),
    selectedOption: text('selected_option'),
    isMarkedForReview: boolean('is_marked_for_review').notNull().default(false),
    isCorrect: boolean('is_correct'),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('exam_session_questions_order_unique_idx').on(
      table.sessionId,
      table.questionOrder
    ),
    uniqueIndex('exam_session_questions_q_unique_idx').on(table.sessionId, table.questionId),
    index('exam_session_questions_session_idx').on(table.sessionId),
    check(
      'exam_session_questions_selected_check',
      sql`${table.selectedOption} IS NULL OR ${table.selectedOption} IN ('A', 'B', 'C', 'D')`
    ),
  ]
);

export const studyMaterials = pgTable(
  'study_materials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subjectId: uuid('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    category: text('category').notNull().default('Notes'),
    faculty: text('faculty'),
    department: text('department'),
    academicLevel: text('academic_level'),
    semester: text('semester'),
    fileType: text('file_type').notNull().default('PDF'),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    storageBackend: text('storage_backend').notNull().default('postgres'),
    objectKey: text('object_key').notNull(),
    originalFilename: text('original_filename'),
    fileData: bytea('file_data'),
    mimeType: text('mime_type').notNull().default('application/pdf'),
    price: numeric('price', { precision: 12, scale: 2 }).notNull().default('0.00'),
    currency: text('currency').notNull().default('NGN'),
    publicationStatus: text('publication_status').notNull().default('published'),
    downloadCount: integer('download_count').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('study_materials_subject_cat_idx').on(table.subjectId, table.category, table.isActive),
    index('study_materials_course_cat_idx').on(table.courseId, table.category, table.isActive),
    index('study_materials_pub_course_idx').on(
      table.courseId,
      table.publicationStatus,
      table.isActive
    ),
    check(
      'study_materials_category_check',
      sql`${table.category} IN ('Tutorials', 'Notes', 'Past Questions', 'Guides', 'Lecture Notes', 'Handouts', 'Practical Guides')`
    ),
    check(
      'study_materials_publication_status_check',
      sql`${table.publicationStatus} IN ('published', 'unpublished')`
    ),
    check(
      'study_materials_storage_backend_check',
      sql`${table.storageBackend} IN ('s3', 'postgres')`
    ),
    check('study_materials_price_check', sql`${table.price} >= 0`),
  ]
);

export const studyMaterialPurchases = pgTable(
  'study_material_purchases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    materialId: uuid('material_id')
      .notNull()
      .references(() => studyMaterials.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    paymentReference: text('payment_reference').notNull(),
    gateway: text('gateway').notNull().default('paystack'),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('NGN'),
    paymentStatus: text('payment_status').notNull().default('pending'),
    gatewayTransactionId: text('gateway_transaction_id'),
    paymentChannel: text('payment_channel'),
    gatewayResponse: jsonb('gateway_response')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    authorizationUrl: text('authorization_url'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('study_material_purchases_ref_unique_idx').on(table.paymentReference),
    uniqueIndex('study_material_purchases_active_student_mat_idx')
      .on(table.studentId, table.materialId)
      .where(sql`${table.paymentStatus} = 'successful'`),
    index('study_material_purchases_student_created_idx').on(table.studentId, table.createdAt),
    index('study_material_purchases_material_status_idx').on(
      table.materialId,
      table.paymentStatus
    ),
    index('study_material_purchases_course_status_idx').on(
      table.courseId,
      table.paymentStatus
    ),
    index('study_material_purchases_gateway_tx_idx')
      .on(table.gatewayTransactionId)
      .where(sql`${table.gatewayTransactionId} IS NOT NULL`),
    check(
      'study_material_purchases_status_check',
      sql`${table.paymentStatus} IN ('pending', 'successful', 'failed', 'refunded')`
    ),
    check('study_material_purchases_amount_check', sql`${table.amount} >= 0`),
  ]
);

export const studyMaterialDownloadLogs = pgTable(
  'study_material_download_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    materialId: uuid('material_id')
      .notNull()
      .references(() => studyMaterials.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    purchaseId: uuid('purchase_id').references(() => studyMaterialPurchases.id, {
      onDelete: 'set null',
    }),
    isFreeDownload: boolean('is_free_download').notNull().default(false),
    paymentStatusSnapshot: text('payment_status_snapshot'),
    ipAddress: text('ip_address'),
    downloadedAt: timestamp('downloaded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('study_material_download_logs_mat_time_idx').on(table.materialId, table.downloadedAt),
    index('study_material_download_logs_student_time_idx').on(table.studentId, table.downloadedAt),
  ]
);

export const registrationPackages = pgTable(
  'registration_packages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    price: numeric('price', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('NGN'),
    tutorialGroupLink: text('tutorial_group_link'),
    status: text('status').notNull().default('active'),
    createdByAdminId: uuid('created_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedByAdminId: uuid('updated_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('registration_packages_status_created_idx').on(table.status, table.createdAt),
    check('registration_packages_status_check', sql`${table.status} IN ('active', 'inactive')`),
    check('registration_packages_price_check', sql`${table.price} >= 0`),
  ]
);

export const registrationPackageCourses = pgTable(
  'registration_package_courses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    packageId: uuid('package_id')
      .notNull()
      .references(() => registrationPackages.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('registration_package_courses_unique_idx').on(table.packageId, table.courseId),
    index('registration_package_courses_course_idx').on(table.courseId, table.packageId),
  ]
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id').references(() => users.id, { onDelete: 'set null' }),
    deletedStudentRef: text('deleted_student_ref'),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'restrict' }),
    packageId: uuid('package_id').references(() => registrationPackages.id, {
      onDelete: 'restrict',
    }),
    paymentScope: text('payment_scope').notNull().default('course'),
    paymentReference: text('payment_reference').notNull(),
    gateway: text('gateway').notNull().default('paystack'),
    whatsappNumber: text('whatsapp_number'),
    courseValue: numeric('course_value', { precision: 12, scale: 2 })
      .notNull()
      .default('2300.00'),
    totalAmountCharged: numeric('total_amount_charged', { precision: 12, scale: 2 })
      .notNull()
      .default('2350.00'),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('NGN'),
    gatewayFee: numeric('gateway_fee', { precision: 12, scale: 2 }),
    gatewayFeeSource: text('gateway_fee_source'),
    netSettlementAmount: numeric('net_settlement_amount', { precision: 12, scale: 2 }),
    settlementVariance: numeric('settlement_variance', { precision: 12, scale: 2 }),
    reconciliationStatus: text('reconciliation_status').notNull().default('pending'),
    feeAbsorbedBy: text('fee_absorbed_by').notNull().default('Acadet CBT'),
    paymentChannel: text('payment_channel'),
    paymentStatus: text('payment_status').notNull().default('pending'),
    gatewayTransactionId: text('gateway_transaction_id'),
    gatewayResponse: jsonb('gateway_response')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    authorizationUrl: text('authorization_url'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('payments_reference_unique_idx').on(table.paymentReference),
    index('payments_student_created_idx').on(table.studentId, table.createdAt),
    index('payments_course_status_idx').on(table.courseId, table.paymentStatus),
    index('payments_package_status_idx').on(table.packageId, table.paymentStatus),
    index('payments_status_created_idx').on(table.paymentStatus, table.createdAt),
    index('payments_reconciliation_idx').on(table.reconciliationStatus, table.createdAt),
    index('payments_gateway_tx_idx')
      .on(table.gatewayTransactionId)
      .where(sql`${table.gatewayTransactionId} IS NOT NULL`),
    check('payments_scope_check', sql`${table.paymentScope} IN ('course', 'package')`),
    check(
      'payments_status_check',
      sql`${table.paymentStatus} IN ('pending', 'successful', 'failed', 'refunded')`
    ),
    check(
      'payments_reconciliation_status_check',
      sql`${table.reconciliationStatus} IN ('pending', 'reconciled', 'shortfall', 'not_applicable')`
    ),
    check('payments_amount_check', sql`${table.amount} >= 0`),
  ]
);

export const courseRegistrations = pgTable(
  'course_registrations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    preservedPaymentRef: text('preserved_payment_ref'),
    preservedAmountPaid: numeric('preserved_amount_paid', { precision: 12, scale: 2 }),
    whatsappNumber: text('whatsapp_number'),
    registrationStatus: text('registration_status').notNull().default('active'),
    activationSource: text('activation_source').notNull().default('paystack'),
    activatedBy: uuid('activated_by').references(() => users.id, { onDelete: 'set null' }),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    deactivatedBy: uuid('deactivated_by').references(() => users.id, { onDelete: 'set null' }),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    adminNote: text('admin_note'),
    registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('course_registrations_payment_unique_idx').on(table.paymentId),
    uniqueIndex('course_registrations_active_student_course_idx')
      .on(table.studentId, table.courseId)
      .where(sql`${table.registrationStatus} = 'active'`),
    index('course_registrations_student_idx').on(table.studentId, table.registeredAt),
    index('course_registrations_course_idx').on(table.courseId, table.registeredAt),
    index('course_registrations_activation_source_idx').on(
      table.activationSource,
      table.registrationStatus,
      table.registeredAt
    ),
    check(
      'course_registrations_status_check',
      sql`${table.registrationStatus} IN ('active', 'pending', 'revoked', 'expired')`
    ),
    check(
      'course_registrations_activation_source_check',
      sql`${table.activationSource} IN ('paystack', 'admin_manual')`
    ),
  ]
);

export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventReference: text('event_reference').notNull(),
    eventType: text('event_type').notNull(),
    paymentReference: text('payment_reference'),
    processingStatus: text('processing_status').notNull().default('received'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    errorMessage: text('error_message'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('payment_webhook_events_ref_unique_idx').on(table.eventReference),
    index('payment_webhook_events_received_idx').on(table.receivedAt),
    check(
      'payment_webhook_events_status_check',
      sql`${table.processingStatus} IN ('received', 'processed', 'ignored', 'failed')`
    ),
  ]
);

export const announcements = pgTable(
  'announcements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    isPinned: boolean('is_pinned').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('announcements_active_pinned_idx').on(table.isActive, table.isPinned)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('audit_logs_actor_created_idx').on(table.actorUserId, table.createdAt)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recipientUserId: uuid('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    senderUserId: uuid('sender_user_id').references(() => users.id, { onDelete: 'set null' }),
    senderName: text('sender_name').notNull().default('Acadet CBT Administration'),
    notificationType: text('notification_type').notNull().default('admin_direct'),
    category: text('category').notNull().default('general'),
    priority: text('priority').notNull().default('normal'),
    scheduledNotificationId: uuid('scheduled_notification_id'),
    alarmEnabled: boolean('alarm_enabled').notNull().default(false),
    activityStartsAt: timestamp('activity_starts_at', { withTimezone: true }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    title: text('title').notNull(),
    message: text('message').notNull(),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    actionLabel: text('action_label'),
    actionUrl: text('action_url'),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notifications_recipient_created_idx').on(table.recipientUserId, table.createdAt),
    index('notifications_type_created_idx').on(table.notificationType, table.createdAt),
    uniqueIndex('notifications_idempotency_unique_idx')
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check(
      'notifications_type_check',
      sql`${table.notificationType} IN ('admin_direct', 'payment_success', 'system', 'announcement', 'urgent', 'tutorial_reminder', 'challenge_reminder', 'course_upload')`
    ),
    check('notifications_priority_check', sql`${table.priority} IN ('normal', 'high', 'urgent')`),
  ]
);

export const notificationReads = pgTable(
  'notification_reads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notification_reads_unique_idx').on(table.notificationId, table.userId),
    index('notification_reads_user_idx').on(table.userId, table.readAt),
  ]
);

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

export const paymentBackups = pgTable(
  'payment_backups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    backupLabel: text('backup_label').notNull(),
    resetScope: text('reset_scope').notNull().default('manual_snapshot'),
    totalPaymentsCount: integer('total_payments_count').notNull().default(0),
    successfulCount: integer('successful_count').notNull().default(0),
    pendingCount: integer('pending_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    testCount: integer('test_count').notNull().default(0),
    snapshotPayload: jsonb('snapshot_payload')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payment_backups_created_idx').on(table.createdAt),
    check(
      'payment_backups_scope_check',
      sql`${table.resetScope} IN ('manual_snapshot', 'test_and_stale', 'full_production_reset')`
    ),
  ]
);

export const siteBranding = pgTable('site_branding', {
  id: text('id').primaryKey().default('default'),
  siteName: text('site_name').notNull().default('Acadet CBT'),
  tagline: text('tagline').notNull().default('...Learn, Practice, Excel'),
  siteDescription: text('site_description')
    .notNull()
    .default(
      'Acadet CBT is an online CBT practice and learning platform in Nigeria helping students prepare with JAMB UTME tests, 100 Level university tutorials, course study materials, and instant performance analytics.'
    ),
  seoTitle: text('seo_title')
    .notNull()
    .default('Acadet CBT – Online CBT Practice and Learning Platform'),
  seoDescription: text('seo_description')
    .notNull()
    .default(
      'Acadet CBT is an online CBT practice and learning platform in Nigeria for JAMB UTME preparation, 100 Level university tutorials, courses, and study materials.'
    ),
  seoKeywords: text('seo_keywords')
    .notNull()
    .default(
      'Acadet CBT, Acadet Learning Hub, online CBT practice Nigeria, JAMB CBT practice, UTME CBT practice, 100 Level university tutorials, computer-based test practice, university exam preparation Nigeria, online course registration, CBT study materials'
    ),
  logoUrl: text('logo_url').notNull().default('/acadet-logo.png'),
  logoObjectKey: text('logo_object_key'),
  faviconUrl: text('favicon_url').notNull().default('/favicon-48x48.png'),
  faviconObjectKey: text('favicon_object_key'),
  contactEmail: text('contact_email').notNull().default('support@acadetcbt.website'),
  contactPhone: text('contact_phone'),
  contactWhatsapp: text('contact_whatsapp'),
  socialLinks: jsonb('social_links').$type<SocialLinksMap>().notNull().default({}),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const founderProfile = pgTable('founder_profile', {
  id: text('id').primaryKey().default('default'),
  fullName: text('full_name').notNull().default('ISAIAH (MENMEX)'),
  positionTitle: text('position_title').notNull().default('Founder & Creator, Acadet CBT'),
  biography: text('biography')
    .notNull()
    .default(
      'Isaiah, popularly known as Menmex, is the Founder and Creator of Acadet CBT. He is a digital content creator and technology enthusiast interested in building practical digital solutions and supporting students through accessible educational resources and technology-driven learning.'
    ),
  founderMessage: text('founder_message')
    .notNull()
    .default(
      'Acadet CBT was established to make learning, examination preparation and academic practice more accessible to students. Our goal is to provide a platform where students can improve their understanding, practise effectively and build confidence in their academic journey.'
    ),
  visionStatement: text('vision_statement')
    .notNull()
    .default(
      'To make structured academic preparation, computer-based testing practice, and accessible study materials available to every student preparing for success.'
    ),
  missionStatement: text('mission_statement')
    .notNull()
    .default(
      'To improve students\u2019 understanding of registered courses, provide reliable CBT simulations and educational resources, and build academic confidence through consistent practice and performance insight.'
    ),
  backgroundStory: text('background_story')
    .notNull()
    .default(
      'Acadet CBT was created under Acadet Learning Hub to bridge the gap between classroom study and realistic computer-based examination readiness, combining curated courses, study materials, verified assessments, and guided tutorial support.'
    ),
  photoUrl: text('photo_url'),
  photoObjectKey: text('photo_object_key'),
  socialLinks: jsonb('social_links').$type<SocialLinksMap>().notNull().default({}),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const paymentVerificationLogs = pgTable(
  'payment_verification_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id').references(() => users.id, { onDelete: 'set null' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    packageId: uuid('package_id').references(() => registrationPackages.id, {
      onDelete: 'set null',
    }),
    paymentReference: text('payment_reference').notNull(),
    verificationSource: text('verification_source').notNull().default('student_manual'),
    verificationResult: text('verification_result').notNull(),
    paymentStatus: text('payment_status'),
    registrationStatus: text('registration_status'),
    paystackStatus: text('paystack_status'),
    paystackAmountKobo: integer('paystack_amount_kobo'),
    paystackCurrency: text('paystack_currency'),
    paystackCustomerEmail: text('paystack_customer_email'),
    paystackTransactionId: text('paystack_transaction_id'),
    paystackPayload: jsonb('paystack_payload')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    reason: text('reason').notNull().default(''),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolutionNote: text('resolution_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payment_verification_logs_result_idx').on(table.verificationResult, table.createdAt),
    index('payment_verification_logs_student_idx').on(table.studentId, table.createdAt),
    index('payment_verification_logs_reference_idx').on(
      table.paymentReference,
      table.createdAt
    ),
    index('payment_verification_logs_course_idx').on(table.courseId, table.createdAt),
    index('payment_verification_logs_package_idx').on(table.packageId, table.createdAt),
    check(
      'payment_verification_logs_source_check',
      sql`${table.verificationSource} IN ('student_manual', 'callback', 'webhook', 'admin_reverify', 'admin_review')`
    ),
    check(
      'payment_verification_logs_result_check',
      sql`${table.verificationResult} IN ('successful', 'already_registered', 'pending', 'failed', 'not_found', 'awaiting_admin_review', 'unauthorized_or_mismatch')`
    ),
  ]
);

export const emailVerificationTokens = pgTable(
  'email_verification_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    email: text('email').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    invalidatedAt: timestamp('invalidated_at', { withTimezone: true }),
    requestIp: text('request_ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('email_verification_tokens_hash_unique_idx').on(table.tokenHash),
    index('email_verification_tokens_user_created_idx').on(table.userId, table.createdAt),
    index('email_verification_tokens_expires_idx').on(table.expiresAt),
    index('email_verification_tokens_active_user_idx')
      .on(table.userId)
      .where(sql`${table.usedAt} IS NULL AND ${table.invalidatedAt} IS NULL`),
  ]
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    invalidatedAt: timestamp('invalidated_at', { withTimezone: true }),
    requestIp: text('request_ip'),
    usedIp: text('used_ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('password_reset_tokens_hash_unique_idx').on(table.tokenHash),
    index('password_reset_tokens_user_created_idx').on(table.userId, table.createdAt),
    index('password_reset_tokens_ip_created_idx')
      .on(table.requestIp, table.createdAt)
      .where(sql`${table.requestIp} IS NOT NULL`),
    index('password_reset_tokens_expires_idx').on(table.expiresAt),
    index('password_reset_tokens_active_user_idx')
      .on(table.userId)
      .where(sql`${table.usedAt} IS NULL AND ${table.invalidatedAt} IS NULL`),
  ]
);

export const emailDeliveryLogs = pgTable(
  'email_delivery_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    recipientEmail: text('recipient_email').notNull(),
    emailType: text('email_type').notNull(),
    subject: text('subject').notNull(),
    deliveryStatus: text('delivery_status').notNull(),
    messageId: text('message_id'),
    providerMessageUuid: text('provider_message_uuid'),
    providerStatus: text('provider_status'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('email_delivery_logs_status_created_idx').on(table.deliveryStatus, table.createdAt),
    index('email_delivery_logs_type_created_idx').on(table.emailType, table.createdAt),
    check(
      'email_delivery_logs_type_check',
      sql`${table.emailType} IN ('verification', 'password_reset', 'password_changed', 'admin_test')`
    ),
    check(
      'email_delivery_logs_delivery_status_check',
      sql`${table.deliveryStatus} IN ('queued', 'delivered', 'bounced', 'sent', 'failed', 'skipped_unconfigured')`
    ),
  ]
);

export const gst111ActivationHistory = pgTable(
  'gst111_activation_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    studentRegistrationCode: text('student_registration_code'),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    courseCode: text('course_code').notNull(),
    registrationId: uuid('registration_id').references(() => courseRegistrations.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull(),
    previousStatus: text('previous_status').notNull(),
    nextStatus: text('next_status').notNull(),
    adminUserId: uuid('admin_user_id').references(() => users.id, { onDelete: 'set null' }),
    adminName: text('admin_name').notNull(),
    adminEmail: text('admin_email').notNull(),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('gst111_activation_history_student_created_idx').on(
      table.studentId,
      table.createdAt
    ),
    index('gst111_activation_history_created_idx').on(table.createdAt),
    check(
      'gst111_activation_history_action_check',
      sql`${table.action} IN ('activated', 'deactivated')`
    ),
  ]
);

export const brandingAssetBinaries = pgTable(
  'branding_asset_binaries',
  {
    slot: text('slot').primaryKey(),
    mimeType: text('mime_type').notNull(),
    fileName: text('file_name').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    fileData: bytea('file_data').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'branding_asset_binaries_slot_check',
      sql`${table.slot} IN ('logo', 'favicon', 'founder-photo')`
    ),
  ]
);

export const rewardChallenges = pgTable(
  'reward_challenges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    isActive: boolean('is_active').notNull().default(false),
    isFeatured: boolean('is_featured').notNull().default(false),
    lifecycleStatus: text('lifecycle_status').notNull().default('draft'),
    rewardAmount: numeric('reward_amount', { precision: 12, scale: 2 })
      .notNull()
      .default('10000.00'),
    rewardCurrency: text('reward_currency').notNull().default('NGN'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('reward_challenges_active_idx').on(table.isActive, table.isFeatured, table.createdAt),
    check(
      'reward_challenges_lifecycle_check',
      sql`${table.lifecycleStatus} IN ('draft', 'active', 'closed', 'deactivated')`
    ),
    check('reward_challenges_reward_amount_check', sql`${table.rewardAmount} >= 0`),
  ]
);

export const rewardChallengeSettings = pgTable(
  'reward_challenge_settings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    timezone: text('timezone').notNull().default('Africa/Lagos'),
    challengeOpenAt: timestamp('challenge_open_at', { withTimezone: true }).notNull().defaultNow(),
    examStartAt: timestamp('exam_start_at', { withTimezone: true }).notNull(),
    examEndAt: timestamp('exam_end_at', { withTimezone: true }).notNull(),
    durationMinutes: integer('duration_minutes').notNull().default(10),
    questionCount: integer('question_count').notNull().default(40),
    selectionMode: text('selection_mode').notNull().default('random'),
    winnerAnnouncementAt: timestamp('winner_announcement_at', { withTimezone: true }).notNull(),
    challengeCloseAt: timestamp('challenge_close_at', { withTimezone: true }),
    examFinalizedAt: timestamp('exam_finalized_at', { withTimezone: true }),
    winnerAnnouncedAt: timestamp('winner_announced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reward_challenge_settings_challenge_unique_idx').on(table.challengeId),
    index('reward_challenge_settings_schedule_idx').on(
      table.examStartAt,
      table.examEndAt,
      table.winnerAnnouncementAt
    ),
    check(
      'reward_challenge_settings_selection_mode_check',
      sql`${table.selectionMode} IN ('random', 'ordered')`
    ),
  ]
);

export const rewardChallengeQuestions = pgTable(
  'reward_challenge_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    questionText: text('question_text').notNull(),
    optionA: text('option_a').notNull(),
    optionB: text('option_b').notNull(),
    optionC: text('option_c').notNull(),
    optionD: text('option_d').notNull(),
    correctOption: text('correct_option').notNull(),
    explanation: text('explanation').notNull().default(''),
    subjectCategory: text('subject_category').notNull().default('General'),
    publicationStatus: text('publication_status').notNull().default('published'),
    sourceType: text('source_type').notNull().default('manual'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('reward_challenge_questions_chal_pub_idx').on(
      table.challengeId,
      table.publicationStatus,
      table.sortOrder,
      table.createdAt
    ),
    check(
      'reward_challenge_questions_correct_check',
      sql`${table.correctOption} IN ('A', 'B', 'C', 'D')`
    ),
    check(
      'reward_challenge_questions_pub_check',
      sql`${table.publicationStatus} IN ('draft', 'published')`
    ),
    check(
      'reward_challenge_questions_source_check',
      sql`${table.sourceType} IN ('manual', 'bulk_upload', 'ai_generated')`
    ),
  ]
);

export const rewardChallengeParticipants = pgTable(
  'reward_challenge_participants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('joined'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reward_challenge_participants_unique_idx').on(table.challengeId, table.studentId),
    index('reward_challenge_participants_student_idx').on(table.studentId, table.joinedAt),
    check(
      'reward_challenge_participants_status_check',
      sql`${table.status} IN ('joined', 'in_progress', 'completed')`
    ),
  ]
);

export const rewardChallengeAttempts = pgTable(
  'reward_challenge_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => rewardChallengeParticipants.id, { onDelete: 'cascade' }),
    questionIdsOrder: jsonb('question_ids_order').$type<string[]>().notNull().default([]),
    totalQuestions: integer('total_questions').notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    completionSeconds: integer('completion_seconds'),
    status: text('status').notNull().default('in_progress'),
    isValid: boolean('is_valid').notNull().default(true),
    submissionSource: text('submission_source'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reward_challenge_attempts_chal_student_unique_idx').on(
      table.challengeId,
      table.studentId
    ),
    index('reward_challenge_attempts_status_expires_idx').on(
      table.challengeId,
      table.status,
      table.expiresAt
    ),
    check(
      'reward_challenge_attempts_status_check',
      sql`${table.status} IN ('in_progress', 'submitted', 'auto_submitted')`
    ),
  ]
);

export const rewardChallengeAnswers = pgTable(
  'reward_challenge_answers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => rewardChallengeAttempts.id, { onDelete: 'cascade' }),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => rewardChallengeQuestions.id, { onDelete: 'cascade' }),
    questionOrder: integer('question_order').notNull(),
    selectedOption: text('selected_option'),
    isMarkedForReview: boolean('is_marked_for_review').notNull().default(false),
    isCorrect: boolean('is_correct'),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('reward_challenge_answers_attempt_order_unique_idx').on(
      table.attemptId,
      table.questionOrder
    ),
    uniqueIndex('reward_challenge_answers_attempt_question_unique_idx').on(
      table.attemptId,
      table.questionId
    ),
    check(
      'reward_challenge_answers_selected_check',
      sql`${table.selectedOption} IS NULL OR ${table.selectedOption} IN ('A', 'B', 'C', 'D')`
    ),
  ]
);

export const rewardChallengeResults = pgTable(
  'reward_challenge_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => rewardChallengeAttempts.id, { onDelete: 'cascade' }),
    totalQuestions: integer('total_questions').notNull(),
    correctAnswers: integer('correct_answers').notNull().default(0),
    wrongAnswers: integer('wrong_answers').notNull().default(0),
    unansweredQuestions: integer('unanswered_questions').notNull().default(0),
    score: integer('score').notNull().default(0),
    percentage: integer('percentage').notNull().default(0),
    completionTimeSeconds: integer('completion_time_seconds').notNull().default(0),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
    isFinalized: boolean('is_finalized').notNull().default(false),
    isValid: boolean('is_valid').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reward_challenge_results_attempt_unique_idx').on(table.attemptId),
    uniqueIndex('reward_challenge_results_chal_student_unique_idx').on(
      table.challengeId,
      table.studentId
    ),
    index('reward_challenge_results_ranking_idx').on(
      table.challengeId,
      table.isValid,
      table.score,
      table.completionTimeSeconds,
      table.submittedAt
    ),
  ]
);

export const rewardChallengeLeaderboards = pgTable(
  'reward_challenge_leaderboards',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => rewardChallengeAttempts.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    studentName: text('student_name').notNull(),
    score: integer('score').notNull(),
    totalQuestions: integer('total_questions').notNull(),
    percentage: integer('percentage').notNull(),
    completionTimeSeconds: integer('completion_time_seconds').notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
    isFinal: boolean('is_final').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reward_challenge_leaderboards_chal_student_unique_idx').on(
      table.challengeId,
      table.studentId
    ),
    index('reward_challenge_leaderboards_chal_pos_idx').on(table.challengeId, table.position),
  ]
);

export const rewardChallengeWinners = pgTable(
  'reward_challenge_winners',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => rewardChallengeAttempts.id, { onDelete: 'cascade' }),
    resultId: uuid('result_id')
      .notNull()
      .references(() => rewardChallengeResults.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(1),
    studentName: text('student_name').notNull(),
    studentRegistrationCode: text('student_registration_code'),
    score: integer('score').notNull(),
    totalQuestions: integer('total_questions').notNull(),
    percentage: integer('percentage').notNull(),
    completionTimeSeconds: integer('completion_time_seconds').notNull(),
    rewardAmount: numeric('reward_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    rewardCurrency: text('reward_currency').notNull().default('NGN'),
    announcedAt: timestamp('announced_at', { withTimezone: true }).notNull().defaultNow(),
    announcementMode: text('announcement_mode').notNull().default('scheduler'),
  },
  (table) => [
    uniqueIndex('reward_challenge_winners_challenge_unique_idx').on(table.challengeId),
    index('reward_challenge_winners_student_idx').on(table.studentId, table.announcedAt),
  ]
);

export const rewardChallengeBankDetails = pgTable(
  'reward_challenge_bank_details',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    winnerId: uuid('winner_id')
      .notNull()
      .references(() => rewardChallengeWinners.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bankName: text('bank_name').notNull(),
    accountNumber: text('account_number').notNull(),
    accountName: text('account_name').notNull(),
    editLocked: boolean('edit_locked').notNull().default(false),
    correctionNote: text('correction_note'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reward_challenge_bank_details_challenge_unique_idx').on(table.challengeId),
    index('reward_challenge_bank_details_student_idx').on(table.studentId, table.submittedAt),
  ]
);

export const rewardChallengePayments = pgTable(
  'reward_challenge_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    winnerId: uuid('winner_id')
      .notNull()
      .references(() => rewardChallengeWinners.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bankDetailsId: uuid('bank_details_id').references(() => rewardChallengeBankDetails.id, {
      onDelete: 'set null',
    }),
    rewardAmount: numeric('reward_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    currency: text('currency').notNull().default('NGN'),
    paymentStatus: text('payment_status').notNull().default('payment_pending'),
    paidByAdminId: uuid('paid_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
    paidByAdminName: text('paid_by_admin_name'),
    paidByAdminEmail: text('paid_by_admin_email'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    paymentReference: text('payment_reference'),
    adminNote: text('admin_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reward_challenge_payments_challenge_unique_idx').on(table.challengeId),
    index('reward_challenge_payments_status_idx').on(table.paymentStatus, table.createdAt),
    check(
      'reward_challenge_payments_status_check',
      sql`${table.paymentStatus} IN ('payment_pending', 'payment_processing', 'payment_completed')`
    ),
  ]
);

export const rewardChallengeNotifications = pgTable(
  'reward_challenge_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => rewardChallenges.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    notificationId: uuid('notification_id').references(() => notifications.id, {
      onDelete: 'set null',
    }),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reward_challenge_notifications_idempotency_unique_idx').on(table.idempotencyKey),
    index('reward_challenge_notifications_chal_student_idx').on(
      table.challengeId,
      table.studentId,
      table.createdAt
    ),
  ]
);

export const studentPackageRegistrations = pgTable(
  'student_package_registrations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    packageId: uuid('package_id')
      .notNull()
      .references(() => registrationPackages.id, { onDelete: 'restrict' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    registrationSource: text('registration_source').notNull(),
    status: text('status').notNull().default('active'),
    whatsappNumber: text('whatsapp_number'),
    migratedByAdminId: uuid('migrated_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    migrationBatchId: uuid('migration_batch_id'),
    notes: text('notes'),
    registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('student_package_regs_active_unique_idx')
      .on(table.studentId, table.packageId)
      .where(sql`${table.status} = 'active'`),
    uniqueIndex('student_package_regs_payment_unique_idx')
      .on(table.paymentId)
      .where(sql`${table.paymentId} IS NOT NULL`),
    index('student_package_regs_student_idx').on(table.studentId, table.registeredAt),
    index('student_package_regs_package_status_idx').on(
      table.packageId,
      table.status,
      table.registeredAt
    ),
    check(
      'student_package_regs_source_check',
      sql`${table.registrationSource} IN ('package_payment', 'historical_migration', 'manual_admin_grant')`
    ),
    check('student_package_regs_status_check', sql`${table.status} IN ('active', 'revoked')`),
  ]
);

export const studentCbtAccessGrants = pgTable(
  'student_cbt_access_grants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    accessSource: text('access_source').notNull(),
    packageId: uuid('package_id').references(() => registrationPackages.id, {
      onDelete: 'set null',
    }),
    packageRegistrationId: uuid('package_registration_id').references(
      () => studentPackageRegistrations.id,
      { onDelete: 'set null' }
    ),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    legacyRegistrationId: uuid('legacy_registration_id').references(() => courseRegistrations.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('active'),
    grantedByAdminId: uuid('granted_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    grantNote: text('grant_note'),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('student_cbt_access_active_unique_idx')
      .on(table.studentId, table.courseId)
      .where(sql`${table.status} = 'active'`),
    index('student_cbt_access_student_status_idx').on(
      table.studentId,
      table.status,
      table.grantedAt
    ),
    index('student_cbt_access_course_status_idx').on(
      table.courseId,
      table.status,
      table.grantedAt
    ),
    index('student_cbt_access_source_status_idx').on(
      table.accessSource,
      table.status,
      table.grantedAt
    ),
    check(
      'student_cbt_access_source_check',
      sql`${table.accessSource} IN ('package_payment', 'historical_migration', 'manual_admin_grant', 'legacy_paystack', 'legacy_admin_manual')`
    ),
    check('student_cbt_access_status_check', sql`${table.status} IN ('active', 'revoked')`),
  ]
);

export const studentMigrationLogs = pgTable(
  'student_migration_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id').notNull(),
    packageId: uuid('package_id')
      .notNull()
      .references(() => registrationPackages.id, { onDelete: 'restrict' }),
    adminUserId: uuid('admin_user_id').references(() => users.id, { onDelete: 'set null' }),
    matchMode: text('match_mode').notNull(),
    selectedCourseIds: jsonb('selected_course_ids').$type<string[]>().notNull().default([]),
    matchedStudentsCount: integer('matched_students_count').notNull().default(0),
    migratedStudentsCount: integer('migrated_students_count').notNull().default(0),
    skippedStudentsCount: integer('skipped_students_count').notNull().default(0),
    grantedCbtCount: integer('granted_cbt_count').notNull().default(0),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('student_migration_logs_created_idx').on(table.createdAt),
    index('student_migration_logs_package_idx').on(table.packageId, table.createdAt),
    check('student_migration_logs_mode_check', sql`${table.matchMode} IN ('any', 'all', 'edit', 'merge')`),
  ]
);

export const paymentReceipts = pgTable(
  'payment_receipts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentId: uuid('payment_id')
      .notNull()
      .unique()
      .references(() => payments.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id').references(() => users.id, { onDelete: 'set null' }),
    receiptNumber: text('receipt_number').notNull().unique(),
    transactionReference: text('transaction_reference').notNull(),
    verificationToken: text('verification_token').notNull().unique(),
    studentNameSnapshot: text('student_name_snapshot').notNull(),
    studentEmailSnapshot: text('student_email_snapshot').notNull().default(''),
    studentPhoneSnapshot: text('student_phone_snapshot'),
    paymentScope: text('payment_scope').notNull().default('course'),
    paymentDescription: text('payment_description').notNull(),
    amountNaira: numeric('amount_naira', { precision: 12, scale: 2 }).notNull(),
    chargesNaira: numeric('charges_naira', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    totalPaidNaira: numeric('total_paid_naira', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('NGN'),
    paymentGateway: text('payment_gateway').notNull(),
    paymentChannel: text('payment_channel'),
    gatewayTransactionId: text('gateway_transaction_id'),
    paymentStatus: text('payment_status').notNull().default('SUCCESSFUL'),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payment_receipts_student_issued_idx').on(table.studentId, table.issuedAt),
    index('payment_receipts_tx_ref_idx').on(table.transactionReference),
    check('payment_receipts_scope_check', sql`${table.paymentScope} IN ('course', 'package')`),
    check('payment_receipts_status_check', sql`${table.paymentStatus} = 'SUCCESSFUL'`),
    check('payment_receipts_amount_check', sql`${table.amountNaira} >= 0`),
    check('payment_receipts_charges_check', sql`${table.chargesNaira} >= 0`),
    check('payment_receipts_total_check', sql`${table.totalPaidNaira} >= 0`),
  ]
);

export interface NotificationCategoryPreferences {
  announcements: boolean;
  urgent: boolean;
  tutorial_reminders: boolean;
  challenge_reminders: boolean;
  course_uploads: boolean;
  payment_confirmations: boolean;
}

export const DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES: NotificationCategoryPreferences = {
  announcements: true,
  urgent: true,
  tutorial_reminders: true,
  challenge_reminders: true,
  course_uploads: true,
  payment_confirmations: true,
};

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fcmToken: text('fcm_token').notNull(),
    deviceLabel: text('device_label').notNull().default('Web Browser'),
    browserName: text('browser_name'),
    platform: text('platform'),
    userAgent: text('user_agent'),
    isActive: boolean('is_active').notNull().default(true),
    failureCount: integer('failure_count').notNull().default(0),
    lastError: text('last_error'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('push_subscriptions_token_unique_idx').on(table.fcmToken),
    index('push_subscriptions_user_active_idx').on(table.userId, table.isActive, table.lastSeenAt),
    index('push_subscriptions_active_idx').on(table.isActive, table.updatedAt),
  ]
);

export const notificationPreferences = pgTable('notification_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  pushEnabled: boolean('push_enabled').notNull().default(true),
  alarmEnabled: boolean('alarm_enabled').notNull().default(true),
  categories: jsonb('categories')
    .$type<NotificationCategoryPreferences>()
    .notNull()
    .default(DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES),
  timezone: text('timezone').notNull().default('Africa/Lagos'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tutorialSchedules = pgTable(
  'tutorial_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    meetingLink: text('meeting_link'),
    venue: text('venue'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    timezone: text('timezone').notNull().default('Africa/Lagos'),
    targetScope: text('target_scope').notNull().default('course_registered'),
    status: text('status').notNull().default('scheduled'),
    scheduleVersion: integer('schedule_version').notNull().default(1),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('tutorial_schedules_starts_status_idx').on(table.status, table.startsAt),
    index('tutorial_schedules_course_idx').on(table.courseId, table.startsAt),
    check(
      'tutorial_schedules_scope_check',
      sql`${table.targetScope} IN ('all_students', 'course_registered')`
    ),
    check(
      'tutorial_schedules_status_check',
      sql`${table.status} IN ('scheduled', 'cancelled', 'completed')`
    ),
  ]
);

export const scheduledNotifications = pgTable(
  'scheduled_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sourceType: text('source_type').notNull(),
    sourceId: uuid('source_id'),
    scheduleVersion: integer('schedule_version').notNull().default(1),
    reminderOffset: text('reminder_offset').notNull().default('immediate'),
    category: text('category').notNull().default('announcements'),
    priority: text('priority').notNull().default('normal'),
    alarmEnabled: boolean('alarm_enabled').notNull().default(false),
    title: text('title').notNull(),
    message: text('message').notNull(),
    actionLabel: text('action_label'),
    actionUrl: text('action_url'),
    targetScope: text('target_scope').notNull().default('all_students'),
    targetCourseId: uuid('target_course_id').references(() => courses.id, { onDelete: 'set null' }),
    targetUserIds: jsonb('target_user_ids').$type<string[]>().notNull().default([]),
    timezone: text('timezone').notNull().default('Africa/Lagos'),
    activityStartsAt: timestamp('activity_starts_at', { withTimezone: true }),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('pending'),
    retryCount: integer('retry_count').notNull().default(0),
    maxRetries: integer('max_retries').notNull().default(3),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    lockedBy: text('locked_by'),
    idempotencyKey: text('idempotency_key'),
    totalRecipients: integer('total_recipients').notNull().default(0),
    pushSentCount: integer('push_sent_count').notNull().default(0),
    pushFailedCount: integer('push_failed_count').notNull().default(0),
    inAppSentCount: integer('in_app_sent_count').notNull().default(0),
    lastError: text('last_error'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('scheduled_notifications_idempotency_unique_idx')
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index('scheduled_notifications_due_idx').on(
      table.status,
      table.scheduledFor,
      table.nextRetryAt
    ),
    index('scheduled_notifications_source_idx').on(table.sourceType, table.sourceId, table.status),
    index('scheduled_notifications_created_idx').on(table.createdAt),
    check(
      'scheduled_notifications_source_type_check',
      sql`${table.sourceType} IN ('admin_broadcast', 'tutorial_schedule', 'reward_challenge', 'course_upload', 'payment_confirmation')`
    ),
    check(
      'scheduled_notifications_offset_check',
      sql`${table.reminderOffset} IN ('immediate', 'scheduled', '10_min_before', '5_min_before', 'start_time')`
    ),
    check(
      'scheduled_notifications_priority_check',
      sql`${table.priority} IN ('normal', 'high', 'urgent')`
    ),
    check(
      'scheduled_notifications_scope_check',
      sql`${table.targetScope} IN ('all_students', 'selected_students', 'course_registered')`
    ),
    check(
      'scheduled_notifications_status_check',
      sql`${table.status} IN ('pending', 'processing', 'sent', 'partial', 'failed', 'cancelled')`
    ),
  ]
);

export const notificationRecipients = pgTable(
  'notification_recipients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scheduledNotificationId: uuid('scheduled_notification_id').references(
      () => scheduledNotifications.id,
      { onDelete: 'cascade' }
    ),
    notificationId: uuid('notification_id').references(() => notifications.id, {
      onDelete: 'cascade',
    }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    inAppStatus: text('in_app_status').notNull().default('delivered'),
    pushStatus: text('push_status').notNull().default('pending'),
    tokenCount: integer('token_count').notNull().default(0),
    deliveredTokens: integer('delivered_tokens').notNull().default(0),
    failedTokens: integer('failed_tokens').notNull().default(0),
    lastError: text('last_error'),
    alarmDismissedAt: timestamp('alarm_dismissed_at', { withTimezone: true }),
    alarmSnoozedUntil: timestamp('alarm_snoozed_until', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notification_recipients_sched_user_unique_idx')
      .on(table.scheduledNotificationId, table.userId)
      .where(sql`${table.scheduledNotificationId} IS NOT NULL`),
    uniqueIndex('notification_recipients_notif_user_unique_idx')
      .on(table.notificationId, table.userId)
      .where(sql`${table.notificationId} IS NOT NULL`),
    index('notification_recipients_user_idx').on(table.userId, table.createdAt),
    index('notification_recipients_sched_status_idx').on(
      table.scheduledNotificationId,
      table.pushStatus
    ),
    check(
      'notification_recipients_in_app_check',
      sql`${table.inAppStatus} IN ('pending', 'delivered', 'skipped', 'failed')`
    ),
    check(
      'notification_recipients_push_check',
      sql`${table.pushStatus} IN ('pending', 'sent', 'failed', 'no_token', 'disabled_by_user')`
    ),
  ]
);

export const fcmSettings = pgTable(
  'fcm_settings',
  {
    id: text('id').primaryKey().default('default'),
    projectId: text('project_id'),
    clientEmail: text('client_email'),
    encryptedServiceAccountJson: text('encrypted_service_account_json'),
    vapidKey: text('vapid_key'),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastTestStatus: text('last_test_status').notNull().default('unconfigured'),
    lastTestMessage: text('last_test_message'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'fcm_settings_test_status_check',
      sql`${table.lastTestStatus} IN ('unconfigured', 'unknown', 'connected', 'failed')`
    ),
  ]
);



