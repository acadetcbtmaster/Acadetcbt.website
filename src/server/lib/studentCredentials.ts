import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getPool } from '../../db/index.js';
import { writeAuditLog } from './audit.js';

let cachedDerivedSecret: Buffer | null = null;

function deriveCredentialVaultKey(): Buffer {
  const configured =
    process.env.STUDENT_CREDENTIAL_SECRET?.trim() ||
    process.env.AI_KEY_ENCRYPTION_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim();

  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }

  if (!cachedDerivedSecret) {
    const seedMaterial = process.env.DATABASE_URL?.trim() || process.cwd();
    cachedDerivedSecret = crypto
      .createHmac('sha256', seedMaterial)
      .update('acadet-student-credential-vault-v1')
      .digest();
  }

  return cachedDerivedSecret;
}

export function encryptStudentCredential(plainPassword: string): string {
  const key = deriveCredentialVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainPassword, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptStudentCredential(payload: string | null | undefined): string | null {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;

  try {
    const [, ivHex, tagHex, dataHex] = parts;
    const key = deriveCredentialVaultKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    const text = decrypted.toString('utf8');
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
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
  createdAt: Date;
  updatedAt: Date;
}

export async function lookupStudentCredentialsForSuperAdmin(params: {
  query: string;
  actorUserId: string;
  ipAddress?: string | null;
}): Promise<{ query: string; matches: SuperAdminStudentCredentialMatch[] }> {
  const cleanQuery = params.query.trim();
  if (cleanQuery.length < 2) {
    throw new Error('Enter at least 2 characters (username, registration number, email, or full name).');
  }

  const normalized = cleanQuery.toLowerCase();
  const likePattern = `%${normalized}%`;
  const pool = getPool();

  const res = await pool.query<{
    id: string;
    fullName: string;
    username: string;
    email: string;
    registrationCode: string | null;
    whatsappNumber: string | null;
    isActive: boolean;
    accountStatus: string;
    emailVerified: boolean;
    encryptedPassword: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>(
    `SELECT
       u.id,
       u.full_name AS "fullName",
       u.username,
       u.email,
       u.registration_code AS "registrationCode",
       u.whatsapp_number AS "whatsappNumber",
       u.is_active AS "isActive",
       u.account_status AS "accountStatus",
       u.email_verified AS "emailVerified",
       u.encrypted_password AS "encryptedPassword",
       u.created_at AS "createdAt",
       u.updated_at AS "updatedAt"
     FROM users u
     WHERE u.role = 'student'
       AND (
         LOWER(u.username) LIKE $1
         OR LOWER(COALESCE(u.registration_code, '')) LIKE $1
         OR LOWER(u.email) LIKE $1
         OR LOWER(u.full_name) LIKE $1
       )
     ORDER BY
       CASE
         WHEN LOWER(u.username) = $2
           OR LOWER(COALESCE(u.registration_code, '')) = $2
           OR LOWER(u.email) = $2
           OR LOWER(u.full_name) = $2 THEN 0
         WHEN LOWER(u.username) LIKE $3
           OR LOWER(COALESCE(u.registration_code, '')) LIKE $3
           OR LOWER(u.email) LIKE $3
           OR LOWER(u.full_name) LIKE $3 THEN 1
         ELSE 2
       END,
       u.created_at DESC
     LIMIT 15`,
    [likePattern, normalized, `${normalized}%`]
  );

  const matches: SuperAdminStudentCredentialMatch[] = res.rows.map((row) => {
    const decrypted = decryptStudentCredential(row.encryptedPassword);
    const resolvedRegCode =
      row.registrationCode?.trim() ||
      `ACD-${row.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    return {
      studentId: row.id,
      fullName: row.fullName,
      username: row.username,
      email: row.email,
      registrationCode: resolvedRegCode,
      whatsappNumber: row.whatsappNumber ?? null,
      accountStatus: row.accountStatus === 'suspended' || !row.isActive ? 'suspended' : 'active',
      emailVerified: Boolean(row.emailVerified),
      hasSavedPassword: decrypted !== null,
      savedPassword: decrypted,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });

  await writeAuditLog({
    actorUserId: params.actorUserId,
    action: 'super_admin.student_credential.lookup',
    entityType: 'user',
    entityId: matches[0]?.studentId ?? null,
    metadata: {
      queryLength: cleanQuery.length,
      matchCount: matches.length,
      matchedStudentIds: matches.map((m) => m.studentId),
    },
    ipAddress: params.ipAddress ?? null,
  });

  return { query: cleanQuery, matches };
}

export async function setStudentPasswordBySuperAdmin(params: {
  studentId: string;
  newPassword: string;
  actorUserId: string;
  ipAddress?: string | null;
}): Promise<SuperAdminStudentCredentialMatch> {
  const pool = getPool();
  const passwordHash = await bcrypt.hash(params.newPassword, 12);
  const encryptedPassword = encryptStudentCredential(params.newPassword);

  const updateRes = await pool.query<{
    id: string;
    fullName: string;
    username: string;
    email: string;
    registrationCode: string | null;
    whatsappNumber: string | null;
    isActive: boolean;
    accountStatus: string;
    emailVerified: boolean;
    createdAt: Date;
    updatedAt: Date;
  }>(
    `UPDATE users
     SET password_hash = $1,
         encrypted_password = $2,
         session_version = COALESCE(session_version, 1) + 1,
         updated_at = NOW()
     WHERE id = $3 AND role = 'student'
     RETURNING
       id,
       full_name AS "fullName",
       username,
       email,
       registration_code AS "registrationCode",
       whatsapp_number AS "whatsappNumber",
       is_active AS "isActive",
       account_status AS "accountStatus",
       email_verified AS "emailVerified",
       created_at AS "createdAt",
       updated_at AS "updatedAt"`,
    [passwordHash, encryptedPassword, params.studentId]
  );

  const row = updateRes.rows[0];
  if (!row) {
    throw new Error('Student account not found.');
  }

  await writeAuditLog({
    actorUserId: params.actorUserId,
    action: 'super_admin.student_credential.set_password',
    entityType: 'user',
    entityId: row.id,
    metadata: {
      studentEmail: row.email,
      username: row.username,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const resolvedRegCode =
    row.registrationCode?.trim() ||
    `ACD-${row.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

  return {
    studentId: row.id,
    fullName: row.fullName,
    username: row.username,
    email: row.email,
    registrationCode: resolvedRegCode,
    whatsappNumber: row.whatsappNumber ?? null,
    accountStatus: row.accountStatus === 'suspended' || !row.isActive ? 'suspended' : 'active',
    emailVerified: Boolean(row.emailVerified),
    hasSavedPassword: true,
    savedPassword: params.newPassword,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
