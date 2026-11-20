/**
 * OpenAPI contracts and schema metadata export for Talora API (/api/v1)
 */

export const API_BASE_PATH = '/api/v1';

export interface ApiErrorResponse {
  code?: string;
  error?: string;
  message?: string;
  field_errors?: Record<string, string[]>;
  request_id?: string;
}

export const ENDPOINTS = {
  HEALTH: '/health',
  AUTH_LOGIN: '/auth/login',
  AUTH_REGISTER: '/auth/register',
  AUTH_LOGOUT: '/auth/logout',
  AUTH_CHANGE_PASSWORD: '/auth/change-password',
  AUTH_CHANGE_EMAIL: '/auth/change-email',
  AUTH_VERIFY_EMAIL_CHANGE: '/auth/verify-email-change',
  ME: '/me',
  ACTIVE_OFFERING: '/active-offering',
  USERS: '/users',
  OFFERINGS: '/offerings',
  OFFERING_ENROLLMENTS: (offeringId: string) => `/offerings/${offeringId}/enrollments`,
  OFFERING_EXPORT: (offeringId: string) => `/offerings/${offeringId}/export`,
  OFFERING_GROUPS_EXPORT: (offeringId: string) => `/offerings/${offeringId}/groups/export`,
  GROUPS: (offeringId: string) => `/offerings/${offeringId}/groups`,
  GROUP_AUTO_ASSIGN: '/groups/auto-assign',
  GROUP_CHANGE_REQUESTS: '/group-change-requests',
  ANNOUNCEMENTS: '/announcements',
  TIMETABLE_EVENTS: '/timetable-events',
  MATERIALS: '/materials',
  ASSIGNMENTS: '/assignments',
  ASSIGNMENT_SUBMISSIONS: (assignmentId: string) => `/assignments/${assignmentId}/submissions`,
  ISSUES: '/issues',
  ROSTER_IMPORT_PREVIEW: '/roster-import/preview',
  ROSTER_IMPORT_EXECUTE: '/roster-import/execute',
  NOTIFICATIONS: '/notifications',
  NOTIFICATION_READ: (notificationId: string) => `/notifications/${notificationId}/read`,
} as const;
