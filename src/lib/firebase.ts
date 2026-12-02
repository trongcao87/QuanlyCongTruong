import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  getDoc,
  serverTimestamp,
  writeBatch,
  collection,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  SEED_COMPANY,
  SEED_SHIFT_TEMPLATES,
  SEED_SITES,
  SEED_TEAMS,
  SEED_WORKERS,
  SEED_HOLIDAYS_2026,
  SEED_OT_POLICIES,
  SEED_OT_ORDERS,
  SEED_MANAGEMENT_ACCOUNTS,
  SEED_SITE_ZONES,
  SEED_WORKER_LOCATIONS,
  SEED_EXPLANATIONS,
  SEED_LEAVE_REQUESTS,
  SEED_LEAVE_BALANCES,
  SEED_NOTIFICATIONS,
  SEED_WAGE_RATE_HISTORY,
  SEED_TIMESHEET_OVERRIDES,
  SEED_PAYROLL_ADJUSTMENTS,
  SEED_PAYROLL_PERIODS,
  SEED_WORKER_DOCUMENTS,
  SEED_BROADCAST_MESSAGES,
  SEED_DEVICE_BINDINGS,
  SEED_SECURITY_FLAGS,
} from '../shared/seedData';
import type {
  AppNotification,
  AttendanceEvent,
  BroadcastMessageRecord,
  DeviceBindingRecord,
  ExplanationRequest,
  HolidayRecord,
  ImportBatchRecord,
  LeaveBalance,
  LeaveRequest,
  ManagementAccount,
  OtOrder,
  OtOrderStatus,
  OtRatePolicy,
  PayrollAdjustment,
  PayrollPeriodRecord,
  SecurityFlagRecord,
  ShiftTemplate,
  Site,
  SiteZone,
  TimesheetOverride,
  UserRole,
  WageRateHistoryEntry,
  WorkerDocumentRecord,
  WorkerLocationPin,
  WorkerProfile,
} from '../shared/types';

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (Firestore offline).');
      return false;
    }
    // Permission denied or not-found confirms live server reachability
    return true;
  }
}

/**
 * Seeds Sprint 0 baseline dataset into Cloud Firestore (Admin only).
 * Uses strict schema keys matching firebase-blueprint.json & firestore.rules.
 */
export async function seedFirestoreBaseline(actorUid: string, actorName: string): Promise<void> {
  try {
    // 1. Ensure company + shift template exist first (sites depend on company via exists())
    const setupBatch = writeBatch(db);
    setupBatch.set(doc(db, 'companies', SEED_COMPANY.id), {
      name: SEED_COMPANY.name,
      taxCode: SEED_COMPANY.taxCode,
      timezone: SEED_COMPANY.timezone,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const shift of SEED_SHIFT_TEMPLATES) {
      setupBatch.set(doc(db, 'shift_templates', shift.id), {
        name: shift.name,
        amIn: shift.amIn,
        amOut: shift.amOut,
        pmIn: shift.pmIn,
        pmOut: shift.pmOut,
        lateToleranceMin: shift.lateToleranceMin,
        earlyToleranceMin: shift.earlyToleranceMin,
        otStart: shift.otStart,
        absenceWarnWorkerMin: shift.absenceWarnWorkerMin,
        absenceAlertCommanderMin: shift.absenceAlertCommanderMin,
        absenceExplainThresholdMin: shift.absenceExplainThresholdMin,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await setupBatch.commit();

    // 2. Write sites (references companies)
    const siteBatch = writeBatch(db);
    for (const site of SEED_SITES) {
      siteBatch.set(doc(db, 'sites', site.id), {
        companyId: site.companyId,
        code: site.code,
        name: site.name,
        investor: site.investor,
        address: site.address,
        status: site.status,
        startDate: site.startDate,
        endDate: site.endDate,
        commanderUserId: site.commanderUserId,
        shiftTemplateId: site.shiftTemplateId,
        centerLat: site.centerLat,
        centerLng: site.centerLng,
        radiusM: site.radiusM,
        toleranceM: site.toleranceM,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await siteBatch.commit();

    // 3. Write teams & workers (work profiles) & holidays
    const catalogBatch = writeBatch(db);
    for (const team of SEED_TEAMS) {
      catalogBatch.set(doc(db, 'teams', team.id), {
        siteId: team.siteId,
        name: team.name,
        leaderUserId: team.leaderUserId,
        tradeFocus: team.tradeFocus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const worker of SEED_WORKERS) {
      catalogBatch.set(doc(db, 'users', worker.id), {
        ownerUid: worker.id === 'usr-admin-01' ? actorUid : worker.id,
        employeeCode: worker.employeeCode,
        fullName: worker.fullName,
        role: worker.role,
        siteId: worker.siteId,
        ...(worker.teamId ? { teamId: worker.teamId } : {}),
        trade: worker.trade,
        status: worker.status,
        dailyRate: worker.dailyRate,
        dailyAllowance: worker.dailyAllowance,
        mustChangePin: worker.mustChangePin,
        deviceBound: worker.deviceBound,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const holiday of SEED_HOLIDAYS_2026) {
      catalogBatch.set(doc(db, 'holidays', holiday.id), {
        date: holiday.date,
        name: holiday.name,
        type: holiday.type,
        year: holiday.year,
        ...(holiday.note ? { note: holiday.note } : {}),
        createdAt: serverTimestamp(),
      });
    }
    await catalogBatch.commit();

    // 4. Write isolated PII subcollection documents
    const piiBatch = writeBatch(db);
    for (const worker of SEED_WORKERS) {
      if (worker.phone) {
        piiBatch.set(doc(db, 'users', worker.id, 'private', 'pii'), {
          ownerUid: worker.id === 'usr-admin-01' ? actorUid : worker.id,
          phone: worker.phone,
          ...(worker.address ? { address: worker.address } : {}),
          ...(worker.cccdMasked ? { cccdMasked: worker.cccdMasked } : {}),
          ...(worker.bankAccountMasked ? { bankAccountMasked: worker.bankAccountMasked } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await piiBatch.commit();

    // 4b. Seed overtime policies, initial overtime orders, and management accounts
    const otBatch = writeBatch(db);
    for (const otPol of SEED_OT_POLICIES) {
      otBatch.set(doc(db, 'ot_policies', otPol.id), {
        siteId: otPol.siteId,
        hoursPerWorkday: otPol.hoursPerWorkday,
        roundUnitMinutes: otPol.roundUnitMinutes,
        weekdayMultiplier: otPol.weekdayMultiplier,
        weekendMultiplier: otPol.weekendMultiplier,
        holidayMultiplier: otPol.holidayMultiplier,
        updatedAt: serverTimestamp(),
      });
    }
    for (const order of SEED_OT_ORDERS) {
      otBatch.set(doc(db, 'ot_orders', order.id), {
        siteId: order.siteId,
        ...(order.teamId ? { teamId: order.teamId } : {}),
        workerId: order.workerId,
        date: order.date,
        fromTime: order.fromTime,
        toTime: order.toTime,
        dayType: order.dayType,
        reason: order.reason,
        status: order.status,
        ...(order.approvedByName ? { approvedByName: order.approvedByName } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const account of SEED_MANAGEMENT_ACCOUNTS) {
      otBatch.set(doc(db, 'management_accounts', account.id), {
        employeeCode: account.employeeCode,
        fullName: account.fullName,
        email: account.email,
        phone: account.phone,
        role: account.role,
        status: account.status,
        allSitesAccess: account.allSitesAccess,
        assignedSiteIds: account.assignedSiteIds,
        permissions: account.permissions,
        ...(account.note ? { note: account.note } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const zone of SEED_SITE_ZONES) {
      otBatch.set(doc(db, 'site_zones', zone.id), {
        siteId: zone.siteId,
        name: zone.name,
        zoneType: zone.zoneType,
        shape: zone.shape,
        ...(zone.polygonCoords ? { polygonJson: JSON.stringify(zone.polygonCoords) } : {}),
        centerLat: zone.centerLat,
        centerLng: zone.centerLng,
        radiusM: zone.radiusM,
        toleranceM: zone.toleranceM,
        areaM2: zone.areaM2,
        perimeterM: zone.perimeterM,
        version: zone.version,
        status: zone.status,
        effectiveFrom: zone.effectiveFrom,
        updatedAt: serverTimestamp(),
      });
    }
    await otBatch.commit();

    // 4c. Seed Sprint 2 live worker locations, explanations, leave requests, balances & notifications
    const s2Batch = writeBatch(db);
    for (const loc of SEED_WORKER_LOCATIONS) {
      s2Batch.set(doc(db, 'worker_locations', loc.workerId), {
        workerId: loc.workerId,
        workerName: loc.workerName,
        employeeCode: loc.employeeCode,
        role: loc.role,
        siteId: loc.siteId,
        ...(loc.teamId ? { teamId: loc.teamId } : {}),
        trade: loc.trade,
        lat: loc.lat,
        lng: loc.lng,
        accuracyM: loc.accuracyM,
        distanceToEdgeM: loc.distanceToEdgeM,
        presenceState: loc.presenceState,
        minutesSinceUpdate: loc.minutesSinceUpdate,
        ...(loc.batteryPct !== undefined ? { batteryPct: loc.batteryPct } : {}),
        ...(loc.note ? { note: loc.note } : {}),
        updatedAt: serverTimestamp(),
      });
    }
    for (const exp of SEED_EXPLANATIONS) {
      s2Batch.set(doc(db, 'explanations', exp.id), {
        siteId: exp.siteId,
        ...(exp.teamId ? { teamId: exp.teamId } : {}),
        workerId: exp.workerId,
        workerName: exp.workerName,
        employeeCode: exp.employeeCode,
        date: exp.date,
        ...(exp.missingSlot ? { missingSlot: exp.missingSlot } : {}),
        category: exp.category,
        reasonTemplate: exp.reasonTemplate,
        detail: exp.detail,
        ...(exp.requestedTimeStr ? { requestedTimeStr: exp.requestedTimeStr } : {}),
        ...(exp.voiceNoteLabel ? { voiceNoteLabel: exp.voiceNoteLabel } : {}),
        status: exp.status,
        ...(exp.level1ByName ? { level1ByName: exp.level1ByName } : {}),
        ...(exp.level1Note ? { level1Note: exp.level1Note } : {}),
        ...(exp.finalByName ? { finalByName: exp.finalByName } : {}),
        ...(exp.finalNote ? { finalNote: exp.finalNote } : {}),
        ...(exp.rejectReason ? { rejectReason: exp.rejectReason } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const lv of SEED_LEAVE_REQUESTS) {
      s2Batch.set(doc(db, 'leave_requests', lv.id), {
        siteId: lv.siteId,
        ...(lv.teamId ? { teamId: lv.teamId } : {}),
        workerId: lv.workerId,
        workerName: lv.workerName,
        employeeCode: lv.employeeCode,
        leaveType: lv.leaveType,
        fromDate: lv.fromDate,
        toDate: lv.toDate,
        ...(lv.halfDay ? { halfDay: lv.halfDay } : {}),
        totalDays: lv.totalDays,
        reason: lv.reason,
        status: lv.status,
        ...(lv.level1ByName ? { level1ByName: lv.level1ByName } : {}),
        ...(lv.level1Note ? { level1Note: lv.level1Note } : {}),
        ...(lv.finalByName ? { finalByName: lv.finalByName } : {}),
        ...(lv.finalNote ? { finalNote: lv.finalNote } : {}),
        ...(lv.rejectReason ? { rejectReason: lv.rejectReason } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const bal of SEED_LEAVE_BALANCES) {
      s2Batch.set(doc(db, 'leave_balances', bal.workerId), {
        workerId: bal.workerId,
        year: bal.year,
        annualEntitlementDays: bal.annualEntitlementDays,
        usedDays: bal.usedDays,
        pendingDays: bal.pendingDays,
        updatedAt: serverTimestamp(),
      });
    }
    for (const n of SEED_NOTIFICATIONS) {
      s2Batch.set(doc(db, 'notifications', n.id), {
        siteId: n.siteId,
        targetUserId: n.targetUserId,
        title: n.title,
        body: n.body,
        category: n.category,
        read: n.read,
        ...(n.relatedEntityId ? { relatedEntityId: n.relatedEntityId } : {}),
        createdAt: serverTimestamp(),
      });
    }
    await s2Batch.commit();

    // 4d. Seed Sprint 3 wage rate history, timesheet overrides, payroll adjustments & periods
    const s3Batch = writeBatch(db);
    for (const wr of SEED_WAGE_RATE_HISTORY) {
      s3Batch.set(doc(db, 'wage_rates', wr.id), {
        workerId: wr.workerId,
        siteId: wr.siteId,
        effectiveFrom: wr.effectiveFrom,
        dailyRate: wr.dailyRate,
        dailyAllowance: wr.dailyAllowance,
        ...(wr.customOtHourlyRate && wr.customOtHourlyRate > 0
          ? { customOtHourlyRate: wr.customOtHourlyRate }
          : {}),
        ...(wr.note ? { note: wr.note } : {}),
        createdByName: wr.createdByName,
        createdAt: serverTimestamp(),
      });
    }
    for (const ov of SEED_TIMESHEET_OVERRIDES) {
      s3Batch.set(doc(db, 'timesheet_overrides', ov.id), {
        siteId: ov.siteId,
        workerId: ov.workerId,
        date: ov.date,
        symbol: ov.symbol,
        workUnits: ov.workUnits,
        reason: ov.reason,
        editedByName: ov.editedByName,
        updatedAt: serverTimestamp(),
      });
    }
    for (const adj of SEED_PAYROLL_ADJUSTMENTS) {
      s3Batch.set(doc(db, 'payroll_adjustments', adj.id), {
        siteId: adj.siteId,
        workerId: adj.workerId,
        monthKey: adj.monthKey,
        type: adj.type,
        title: adj.title,
        amount: adj.amount,
        date: adj.date,
        ...(adj.note ? { note: adj.note } : {}),
        createdByName: adj.createdByName,
        createdAt: serverTimestamp(),
      });
    }
    for (const per of SEED_PAYROLL_PERIODS) {
      s3Batch.set(doc(db, 'payroll_periods', per.id), {
        siteId: per.siteId,
        monthKey: per.monthKey,
        status: per.status,
        ...(per.lockedByName ? { lockedByName: per.lockedByName } : {}),
        ...(per.unlockedByName ? { unlockedByName: per.unlockedByName } : {}),
        ...(per.unlockReason ? { unlockReason: per.unlockReason } : {}),
        updatedAt: serverTimestamp(),
      });
    }
    await s3Batch.commit();

    // 4e. Sprint 4 seed documents, broadcasts, device bindings & security flags
    const s4Batch = writeBatch(db);
    for (const d of SEED_WORKER_DOCUMENTS) {
      s4Batch.set(doc(db, 'worker_documents', d.id), {
        siteId: d.siteId,
        workerId: d.workerId,
        workerName: d.workerName,
        employeeCode: d.employeeCode,
        docType: d.docType,
        title: d.title,
        documentNumberMasked: d.documentNumberMasked,
        issuedDate: d.issuedDate,
        ...(d.expiryDate ? { expiryDate: d.expiryDate } : {}),
        ...(d.issuer ? { issuer: d.issuer } : {}),
        ...(d.contractType ? { contractType: d.contractType } : {}),
        ...(d.bankName ? { bankName: d.bankName } : {}),
        ...(d.bankAccountMasked ? { bankAccountMasked: d.bankAccountMasked } : {}),
        ...(d.verifiedByName ? { verifiedByName: d.verifiedByName } : {}),
        uploadedByName: d.uploadedByName,
        createdAt: serverTimestamp(),
      });
    }
    for (const b of SEED_BROADCAST_MESSAGES) {
      s4Batch.set(doc(db, 'broadcast_messages', b.id), {
        siteId: b.siteId,
        targetScope: b.targetScope,
        ...(b.targetTeamId ? { targetTeamId: b.targetTeamId } : {}),
        ...(b.targetWorkerId ? { targetWorkerId: b.targetWorkerId } : {}),
        targetLabel: b.targetLabel,
        priority: b.priority,
        title: b.title,
        body: b.body,
        recipientCount: b.recipientCount,
        readCount: b.readCount,
        sentByName: b.sentByName,
        sentByRole: b.sentByRole,
        createdAt: serverTimestamp(),
      });
    }
    for (const dev of SEED_DEVICE_BINDINGS) {
      s4Batch.set(doc(db, 'device_bindings', dev.workerId), {
        workerId: dev.workerId,
        siteId: dev.siteId,
        employeeCode: dev.employeeCode,
        workerName: dev.workerName,
        deviceBound: dev.deviceBound,
        ...(dev.deviceId ? { deviceId: dev.deviceId } : {}),
        deviceLabel: dev.deviceLabel,
        osVersion: dev.osVersion,
        failedPinAttempts: dev.failedPinAttempts,
        pinLocked: dev.pinLocked,
        updatedAt: serverTimestamp(),
      });
    }
    for (const fl of SEED_SECURITY_FLAGS) {
      s4Batch.set(doc(db, 'security_flags', fl.id), {
        siteId: fl.siteId,
        workerId: fl.workerId,
        workerName: fl.workerName,
        employeeCode: fl.employeeCode,
        flagType: fl.flagType,
        severity: fl.severity,
        detail: fl.detail,
        ...(fl.speedKmh !== undefined ? { speedKmh: fl.speedKmh } : {}),
        ...(fl.distanceToEdgeM !== undefined ? { distanceToEdgeM: fl.distanceToEdgeM } : {}),
        resolved: fl.resolved,
        createdAt: serverTimestamp(),
      });
    }
    await s4Batch.commit();

    // 5. Append audit trail entry
    await addDoc(collection(db, 'audit_logs'), {
      actorUid,
      actorName,
      actorRole: 'ADMIN' as UserRole,
      action: 'SEED_DATABASE',
      entity: 'sites',
      entityId: SEED_SITES[0].id,
      summary: 'Khởi tạo dữ liệu mẫu Sprint 0 trên Cloud Firestore (1 công trường, 2 tổ, 20 công nhân, 11 ngày lễ).',
      siteId: SEED_SITES[0].id,
      at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedFirestoreBaseline');
  }
}

export async function recordConsentInFirestore(userId: string): Promise<void> {
  try {
    await addDoc(collection(db, 'consents'), {
      userId,
      purpose: 'Thu thập vị trí GPS trong khung giờ ca làm việc phục vụ chấm công (Luật 91/2025/QH15)',
      version: 'v1.0-2026',
      accepted: true,
      acceptedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'consents');
  }
}

export async function appendAuditLogInFirestore(entry: {
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
  siteId?: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'audit_logs'), {
      actorUid: entry.actorUid,
      actorName: entry.actorName,
      actorRole: entry.actorRole,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      summary: entry.summary,
      ...(entry.siteId ? { siteId: entry.siteId } : {}),
      at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'audit_logs');
  }
}

export async function fetchCollectionSafely<T>(collectionName: string): Promise<Array<T & { id: string }>> {
  try {
    const snap = await getDocs(collection(db, collectionName));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export async function saveOtPolicyInFirestore(policy: OtRatePolicy): Promise<void> {
  try {
    await setDoc(doc(db, 'ot_policies', policy.id), {
      siteId: policy.siteId,
      hoursPerWorkday: policy.hoursPerWorkday,
      roundUnitMinutes: policy.roundUnitMinutes,
      weekdayMultiplier: policy.weekdayMultiplier,
      weekendMultiplier: policy.weekendMultiplier,
      holidayMultiplier: policy.holidayMultiplier,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ot_policies/${policy.id}`);
  }
}

export async function createOtOrderInFirestore(order: OtOrder): Promise<void> {
  try {
    await setDoc(doc(db, 'ot_orders', order.id), {
      siteId: order.siteId,
      ...(order.teamId ? { teamId: order.teamId } : {}),
      workerId: order.workerId,
      date: order.date,
      fromTime: order.fromTime,
      toTime: order.toTime,
      dayType: order.dayType,
      reason: order.reason,
      status: order.status,
      ...(order.approvedByName ? { approvedByName: order.approvedByName } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ot_orders/${order.id}`);
  }
}

export async function updateOtOrderStatusInFirestore(
  orderId: string,
  status: OtOrderStatus,
  approvedByName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'ot_orders', orderId), {
      status,
      approvedByName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ot_orders/${orderId}`);
  }
}

export async function updateWorkerRatesInFirestore(
  workerId: string,
  updates: {
    dailyRate: number;
    dailyAllowance: number;
    customOtHourlyRate?: number | null;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', workerId), {
      dailyRate: updates.dailyRate,
      dailyAllowance: updates.dailyAllowance,
      customOtHourlyRate:
        updates.customOtHourlyRate && updates.customOtHourlyRate > 0
          ? updates.customOtHourlyRate
          : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${workerId}`);
  }
}

/**
 * Ghi tài liệu "tạo mới hoặc cập nhật": luật Firestore bắt createdAt phải GIỮ NGUYÊN khi cập nhật,
 * nên bản đã có phải ghi bằng updateDoc (không gửi createdAt); chưa có thì mới tạo (kèm createdAt).
 */
async function upsertDocWithCreatedAt(
  collectionName: string,
  id: string,
  fields: Record<string, unknown>
): Promise<void> {
  const ref = doc(db, collectionName, id);
  try {
    await updateDoc(ref, { ...fields, updatedAt: serverTimestamp() });
  } catch (error) {
    if ((error as { code?: string })?.code === 'not-found') {
      await setDoc(ref, { ...fields, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      return;
    }
    throw error;
  }
}

export async function createSiteInFirestore(site: Site): Promise<void> {
  try {
    await upsertDocWithCreatedAt('sites', site.id, {
      companyId: site.companyId,
      code: site.code,
      name: site.name,
      investor: site.investor,
      address: site.address,
      status: site.status,
      startDate: site.startDate,
      endDate: site.endDate,
      commanderUserId: site.commanderUserId,
      shiftTemplateId: site.shiftTemplateId,
      centerLat: site.centerLat,
      centerLng: site.centerLng,
      radiusM: site.radiusM,
      toleranceM: site.toleranceM,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sites/${site.id}`);
  }
}

export async function createManagementAccountInFirestore(account: ManagementAccount): Promise<void> {
  try {
    await setDoc(doc(db, 'management_accounts', account.id), {
      employeeCode: account.employeeCode,
      fullName: account.fullName,
      email: account.email,
      phone: account.phone,
      role: account.role,
      status: account.status,
      allSitesAccess: account.allSitesAccess,
      assignedSiteIds: account.assignedSiteIds,
      permissions: account.permissions,
      ...(account.note ? { note: account.note } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `management_accounts/${account.id}`);
  }
}

export async function updateManagementAccountInFirestore(account: ManagementAccount): Promise<void> {
  try {
    await updateDoc(doc(db, 'management_accounts', account.id), {
      employeeCode: account.employeeCode,
      fullName: account.fullName,
      email: account.email,
      phone: account.phone,
      role: account.role,
      status: account.status,
      allSitesAccess: account.allSitesAccess,
      assignedSiteIds: account.assignedSiteIds,
      permissions: account.permissions,
      ...(account.note ? { note: account.note } : { note: '' }),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `management_accounts/${account.id}`);
  }
}

export async function saveSiteZoneInFirestore(zone: SiteZone): Promise<void> {
  try {
    await setDoc(doc(db, 'site_zones', zone.id), {
      siteId: zone.siteId,
      name: zone.name,
      zoneType: zone.zoneType,
      shape: zone.shape,
      ...(zone.polygonCoords ? { polygonJson: JSON.stringify(zone.polygonCoords) } : {}),
      centerLat: zone.centerLat,
      centerLng: zone.centerLng,
      radiusM: zone.radiusM,
      toleranceM: zone.toleranceM,
      areaM2: zone.areaM2,
      perimeterM: zone.perimeterM,
      version: zone.version,
      status: zone.status,
      effectiveFrom: zone.effectiveFrom,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `site_zones/${zone.id}`);
  }
}

export async function saveShiftTemplateInFirestore(shift: ShiftTemplate): Promise<void> {
  try {
    await upsertDocWithCreatedAt('shift_templates', shift.id, {
      name: shift.name,
      amIn: shift.amIn,
      amOut: shift.amOut,
      pmIn: shift.pmIn,
      pmOut: shift.pmOut,
      lateToleranceMin: shift.lateToleranceMin,
      earlyToleranceMin: shift.earlyToleranceMin,
      otStart: shift.otStart,
      absenceWarnWorkerMin: shift.absenceWarnWorkerMin,
      absenceAlertCommanderMin: shift.absenceAlertCommanderMin,
      absenceExplainThresholdMin: shift.absenceExplainThresholdMin,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shift_templates/${shift.id}`);
  }
}

/** Admin: nhận chấm công của mọi công nhân theo thời gian thực. */
export function subscribeAttendanceEvents(
  onData: (events: AttendanceEvent[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'attendance_events'),
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          delete raw.recordedAt;
          return { id: d.id, ...raw, synced: true } as unknown as AttendanceEvent;
        })
      );
    },
    (err) => onError?.(err)
  );
}

export async function recordAttendanceEventInFirestore(evt: AttendanceEvent): Promise<void> {
  const ref = doc(db, 'attendance_events', evt.id);
  try {
    await setDoc(ref, {
      clientEventId: evt.clientEventId,
      siteId: evt.siteId,
      workerId: evt.workerId,
      workerName: evt.workerName,
      date: evt.date,
      slot: evt.slot,
      timeStr: evt.timeStr,
      source: evt.source,
      lat: evt.lat,
      lng: evt.lng,
      accuracyM: evt.accuracyM,
      distanceToEdgeM: evt.distanceToEdgeM,
      insideZone: evt.insideZone,
      insideTolerance: evt.insideTolerance,
      isMocked: evt.isMocked,
      ...(evt.note ? { note: evt.note } : {}),
      recordedAt: serverTimestamp(),
    });
  } catch (error) {
    // Gửi lại sự kiện đã lên máy chủ trước đó: luật cấm ghi đè → coi như thành công nếu đã tồn tại.
    try {
      if ((await getDoc(ref)).exists()) return;
    } catch {
      /* bỏ qua, báo lỗi gốc bên dưới */
    }
    handleFirestoreError(error, OperationType.CREATE, `attendance_events/${evt.id}`);
  }
}

export async function saveWorkerProfileInFirestore(w: WorkerProfile): Promise<void> {
  try {
    await upsertDocWithCreatedAt('users', w.id, {
      ownerUid: w.ownerUid || w.id,
      employeeCode: w.employeeCode,
      fullName: w.fullName,
      role: w.role,
      siteId: w.siteId,
      ...(w.teamId ? { teamId: w.teamId } : {}),
      trade: w.trade,
      status: w.status,
      dailyRate: w.dailyRate,
      dailyAllowance: w.dailyAllowance,
      mustChangePin: w.mustChangePin,
      deviceBound: w.deviceBound,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${w.id}`);
  }
}

export async function syncImportedWorkersToFirestore(
  workersToSave: WorkerProfile[],
  batchRecord: ImportBatchRecord
): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const w of workersToSave) {
      batch.set(doc(db, 'users', w.id), {
        ownerUid: w.ownerUid || w.id,
        employeeCode: w.employeeCode,
        fullName: w.fullName,
        role: w.role,
        siteId: w.siteId,
        ...(w.teamId ? { teamId: w.teamId } : {}),
        trade: w.trade,
        status: w.status,
        dailyRate: w.dailyRate,
        dailyAllowance: w.dailyAllowance,
        mustChangePin: w.mustChangePin,
        deviceBound: w.deviceBound,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'import_batches', batchRecord.id), {
      siteId: batchRecord.siteId,
      fileName: batchRecord.fileName,
      importedByName: batchRecord.importedByName,
      createdCount: batchRecord.createdCount,
      updatedCount: batchRecord.updatedCount,
      errorCount: batchRecord.errorCount,
      skippedCount: batchRecord.skippedCount,
      reverted: batchRecord.reverted,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `import_batches/${batchRecord.id}`);
  }
}

// ---------------------------------------------------------------------------
// Sprint 2: Realtime Worker Locations, 2-Level Workflows, Holidays CRUD & Notifications
// ---------------------------------------------------------------------------
export async function upsertWorkerLocationInFirestore(loc: WorkerLocationPin): Promise<void> {
  try {
    await setDoc(doc(db, 'worker_locations', loc.workerId), {
      workerId: loc.workerId,
      workerName: loc.workerName,
      employeeCode: loc.employeeCode,
      role: loc.role,
      siteId: loc.siteId,
      ...(loc.teamId ? { teamId: loc.teamId } : {}),
      trade: loc.trade,
      lat: loc.lat,
      lng: loc.lng,
      accuracyM: loc.accuracyM,
      distanceToEdgeM: loc.distanceToEdgeM,
      presenceState: loc.presenceState,
      minutesSinceUpdate: loc.minutesSinceUpdate,
      ...(loc.batteryPct !== undefined ? { batteryPct: loc.batteryPct } : {}),
      ...(loc.note ? { note: loc.note } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `worker_locations/${loc.workerId}`);
  }
}

export function subscribeWorkerLocations(
  onData: (pins: WorkerLocationPin[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'worker_locations'),
    (snap) => {
      const pins: WorkerLocationPin[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          workerId: String(raw.workerId || d.id),
          workerName: String(raw.workerName || ''),
          employeeCode: String(raw.employeeCode || ''),
          role: (raw.role as UserRole) || 'WORKER',
          siteId: String(raw.siteId || ''),
          teamId: raw.teamId ? String(raw.teamId) : undefined,
          trade: String(raw.trade || ''),
          lat: Number(raw.lat || 0),
          lng: Number(raw.lng || 0),
          accuracyM: Number(raw.accuracyM || 10),
          distanceToEdgeM: Number(raw.distanceToEdgeM || 0),
          presenceState: (raw.presenceState as WorkerLocationPin['presenceState']) || 'IN_ZONE',
          lastUpdatedIso: new Date().toISOString(),
          minutesSinceUpdate: Number(raw.minutesSinceUpdate || 0),
          batteryPct: raw.batteryPct !== undefined ? Number(raw.batteryPct) : undefined,
          note: raw.note ? String(raw.note) : undefined,
        };
      });
      if (pins.length > 0) {
        onData(pins);
      }
    },
    (error) => {
      console.warn('Worker locations realtime listener warning:', error.message);
    }
  );
}

export async function saveExplanationInFirestore(
  exp: ExplanationRequest,
  isNew: boolean
): Promise<void> {
  try {
    if (isNew) {
      await setDoc(doc(db, 'explanations', exp.id), {
        siteId: exp.siteId,
        ...(exp.teamId ? { teamId: exp.teamId } : {}),
        workerId: exp.workerId,
        workerName: exp.workerName,
        employeeCode: exp.employeeCode,
        date: exp.date,
        ...(exp.missingSlot ? { missingSlot: exp.missingSlot } : {}),
        category: exp.category,
        reasonTemplate: exp.reasonTemplate,
        detail: exp.detail,
        ...(exp.requestedTimeStr ? { requestedTimeStr: exp.requestedTimeStr } : {}),
        ...(exp.voiceNoteLabel ? { voiceNoteLabel: exp.voiceNoteLabel } : {}),
        status: exp.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'explanations', exp.id), {
        status: exp.status,
        ...(exp.level1ByName ? { level1ByName: exp.level1ByName } : {}),
        ...(exp.level1Note ? { level1Note: exp.level1Note } : {}),
        ...(exp.finalByName ? { finalByName: exp.finalByName } : {}),
        ...(exp.finalNote ? { finalNote: exp.finalNote } : {}),
        ...(exp.rejectReason ? { rejectReason: exp.rejectReason } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `explanations/${exp.id}`
    );
  }
}

export async function saveLeaveRequestInFirestore(
  lv: LeaveRequest,
  isNew: boolean
): Promise<void> {
  try {
    if (isNew) {
      await setDoc(doc(db, 'leave_requests', lv.id), {
        siteId: lv.siteId,
        ...(lv.teamId ? { teamId: lv.teamId } : {}),
        workerId: lv.workerId,
        workerName: lv.workerName,
        employeeCode: lv.employeeCode,
        leaveType: lv.leaveType,
        fromDate: lv.fromDate,
        toDate: lv.toDate,
        ...(lv.halfDay ? { halfDay: lv.halfDay } : {}),
        totalDays: lv.totalDays,
        reason: lv.reason,
        status: lv.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'leave_requests', lv.id), {
        status: lv.status,
        ...(lv.level1ByName ? { level1ByName: lv.level1ByName } : {}),
        ...(lv.level1Note ? { level1Note: lv.level1Note } : {}),
        ...(lv.finalByName ? { finalByName: lv.finalByName } : {}),
        ...(lv.finalNote ? { finalNote: lv.finalNote } : {}),
        ...(lv.rejectReason ? { rejectReason: lv.rejectReason } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `leave_requests/${lv.id}`
    );
  }
}

export async function saveLeaveBalanceInFirestore(bal: LeaveBalance): Promise<void> {
  try {
    await setDoc(doc(db, 'leave_balances', bal.workerId), {
      workerId: bal.workerId,
      year: bal.year,
      annualEntitlementDays: bal.annualEntitlementDays,
      usedDays: bal.usedDays,
      pendingDays: bal.pendingDays,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `leave_balances/${bal.workerId}`);
  }
}

export async function saveNotificationInFirestore(notif: AppNotification): Promise<void> {
  try {
    await setDoc(doc(db, 'notifications', notif.id), {
      siteId: notif.siteId,
      targetUserId: notif.targetUserId,
      title: notif.title,
      body: notif.body,
      category: notif.category,
      read: notif.read,
      ...(notif.relatedEntityId ? { relatedEntityId: notif.relatedEntityId } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${notif.id}`);
  }
}

export async function markNotificationReadInFirestore(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function saveHolidayInFirestore(
  holiday: HolidayRecord,
  isNew: boolean
): Promise<void> {
  try {
    if (isNew) {
      await setDoc(doc(db, 'holidays', holiday.id), {
        date: holiday.date,
        name: holiday.name,
        type: holiday.type,
        ...(holiday.scopeSiteId ? { scopeSiteId: holiday.scopeSiteId } : {}),
        year: holiday.year,
        ...(holiday.note ? { note: holiday.note } : {}),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'holidays', holiday.id), {
        date: holiday.date,
        name: holiday.name,
        type: holiday.type,
        scopeSiteId: holiday.scopeSiteId ? holiday.scopeSiteId : deleteField(),
        year: holiday.year,
        note: holiday.note ? holiday.note : deleteField(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `holidays/${holiday.id}`
    );
  }
}

export async function deleteHolidayInFirestore(holidayId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'holidays', holidayId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `holidays/${holidayId}`);
  }
}

// ---------------------------------------------------------------------------
// Sprint 3: Wage Rate History, Timesheet Overrides, Payroll Adjustments & Period Locks
// ---------------------------------------------------------------------------
export async function saveWageRateHistoryInFirestore(entry: WageRateHistoryEntry): Promise<void> {
  try {
    await setDoc(doc(db, 'wage_rates', entry.id), {
      workerId: entry.workerId,
      siteId: entry.siteId,
      effectiveFrom: entry.effectiveFrom,
      dailyRate: entry.dailyRate,
      dailyAllowance: entry.dailyAllowance,
      ...(entry.customOtHourlyRate && entry.customOtHourlyRate > 0
        ? { customOtHourlyRate: entry.customOtHourlyRate }
        : {}),
      ...(entry.note ? { note: entry.note } : {}),
      createdByName: entry.createdByName,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `wage_rates/${entry.id}`);
  }
}

export async function saveTimesheetOverrideInFirestore(ov: TimesheetOverride): Promise<void> {
  try {
    await setDoc(doc(db, 'timesheet_overrides', ov.id), {
      siteId: ov.siteId,
      workerId: ov.workerId,
      date: ov.date,
      symbol: ov.symbol,
      workUnits: ov.workUnits,
      reason: ov.reason,
      editedByName: ov.editedByName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `timesheet_overrides/${ov.id}`);
  }
}

export async function savePayrollAdjustmentInFirestore(adj: PayrollAdjustment): Promise<void> {
  try {
    await setDoc(doc(db, 'payroll_adjustments', adj.id), {
      siteId: adj.siteId,
      workerId: adj.workerId,
      monthKey: adj.monthKey,
      type: adj.type,
      title: adj.title,
      amount: adj.amount,
      date: adj.date,
      ...(adj.note ? { note: adj.note } : {}),
      createdByName: adj.createdByName,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `payroll_adjustments/${adj.id}`);
  }
}

export async function deletePayrollAdjustmentInFirestore(adjustmentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'payroll_adjustments', adjustmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `payroll_adjustments/${adjustmentId}`);
  }
}

export async function savePayrollPeriodInFirestore(period: PayrollPeriodRecord): Promise<void> {
  try {
    await setDoc(doc(db, 'payroll_periods', period.id), {
      siteId: period.siteId,
      monthKey: period.monthKey,
      status: period.status,
      ...(period.lockedByName ? { lockedByName: period.lockedByName } : {}),
      ...(period.unlockedByName ? { unlockedByName: period.unlockedByName } : {}),
      ...(period.unlockReason ? { unlockReason: period.unlockReason } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payroll_periods/${period.id}`);
  }
}

// ---------------------------------------------------------------------------
// Sprint 4: Worker Documents, Broadcasts, Device Bindings & Security Flags
// ---------------------------------------------------------------------------
export async function saveWorkerDocumentInFirestore(record: WorkerDocumentRecord): Promise<void> {
  try {
    await setDoc(doc(db, 'worker_documents', record.id), {
      siteId: record.siteId,
      workerId: record.workerId,
      workerName: record.workerName,
      employeeCode: record.employeeCode,
      docType: record.docType,
      title: record.title,
      documentNumberMasked: record.documentNumberMasked,
      ...(record.encryptedValue ? { encryptedValue: record.encryptedValue } : {}),
      issuedDate: record.issuedDate,
      ...(record.expiryDate ? { expiryDate: record.expiryDate } : {}),
      ...(record.issuer ? { issuer: record.issuer } : {}),
      ...(record.contractType ? { contractType: record.contractType } : {}),
      ...(record.bankName ? { bankName: record.bankName } : {}),
      ...(record.bankAccountMasked ? { bankAccountMasked: record.bankAccountMasked } : {}),
      ...(record.verifiedByName ? { verifiedByName: record.verifiedByName } : {}),
      uploadedByName: record.uploadedByName,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `worker_documents/${record.id}`);
  }
}

export async function saveBroadcastMessageInFirestore(msg: BroadcastMessageRecord): Promise<void> {
  try {
    await setDoc(doc(db, 'broadcast_messages', msg.id), {
      siteId: msg.siteId,
      targetScope: msg.targetScope,
      ...(msg.targetTeamId ? { targetTeamId: msg.targetTeamId } : {}),
      ...(msg.targetWorkerId ? { targetWorkerId: msg.targetWorkerId } : {}),
      targetLabel: msg.targetLabel,
      priority: msg.priority,
      title: msg.title,
      body: msg.body,
      recipientCount: msg.recipientCount,
      readCount: msg.readCount,
      sentByName: msg.sentByName,
      sentByRole: msg.sentByRole,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `broadcast_messages/${msg.id}`);
  }
}

export async function saveDeviceBindingInFirestore(binding: DeviceBindingRecord): Promise<void> {
  try {
    await setDoc(doc(db, 'device_bindings', binding.workerId), {
      workerId: binding.workerId,
      siteId: binding.siteId,
      employeeCode: binding.employeeCode,
      workerName: binding.workerName,
      deviceBound: binding.deviceBound,
      ...(binding.deviceId ? { deviceId: binding.deviceId } : {}),
      deviceLabel: binding.deviceLabel,
      osVersion: binding.osVersion,
      failedPinAttempts: binding.failedPinAttempts,
      pinLocked: binding.pinLocked,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `device_bindings/${binding.workerId}`);
  }
}

export async function resolveSecurityFlagInFirestore(flagId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'security_flags', flagId), {
      resolved: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `security_flags/${flagId}`);
  }
}

export async function saveSecurityFlagInFirestore(flag: SecurityFlagRecord): Promise<void> {
  try {
    await setDoc(doc(db, 'security_flags', flag.id), {
      siteId: flag.siteId,
      workerId: flag.workerId,
      workerName: flag.workerName,
      employeeCode: flag.employeeCode,
      flagType: flag.flagType,
      severity: flag.severity,
      detail: flag.detail,
      ...(flag.speedKmh !== undefined ? { speedKmh: flag.speedKmh } : {}),
      ...(flag.distanceToEdgeM !== undefined ? { distanceToEdgeM: flag.distanceToEdgeM } : {}),
      resolved: flag.resolved,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `security_flags/${flag.id}`);
  }
}





