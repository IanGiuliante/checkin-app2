import {
  DEFAULT_FACE_MATCH_THRESHOLD,
  DEFAULT_ORPHAN_SHIFT_HOURS,
  DEFAULT_TIMEZONE,
} from '../domain/constants';
import type { SuperAdminDefaults } from '../domain/models';

const STORAGE_KEY = 'laboro_superadmin_defaults';

export function loadSuperAdminDefaults(): SuperAdminDefaults {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        timezone: DEFAULT_TIMEZONE,
        faceMatchThreshold: DEFAULT_FACE_MATCH_THRESHOLD,
        orphanShiftHours: DEFAULT_ORPHAN_SHIFT_HOURS,
      };
    }
    const parsed = JSON.parse(raw) as Partial<SuperAdminDefaults>;
    return {
      timezone:
        typeof parsed.timezone === 'string' && parsed.timezone.trim()
          ? parsed.timezone.trim()
          : DEFAULT_TIMEZONE,
      faceMatchThreshold:
        Number.isFinite(Number(parsed.faceMatchThreshold)) &&
        Number(parsed.faceMatchThreshold) > 0.2 &&
        Number(parsed.faceMatchThreshold) < 1
          ? Number(parsed.faceMatchThreshold)
          : DEFAULT_FACE_MATCH_THRESHOLD,
      orphanShiftHours:
        Number.isFinite(Number(parsed.orphanShiftHours)) &&
        Number(parsed.orphanShiftHours) >= 4 &&
        Number(parsed.orphanShiftHours) <= 24
          ? Number(parsed.orphanShiftHours)
          : DEFAULT_ORPHAN_SHIFT_HOURS,
    };
  } catch {
    return {
      timezone: DEFAULT_TIMEZONE,
      faceMatchThreshold: DEFAULT_FACE_MATCH_THRESHOLD,
      orphanShiftHours: DEFAULT_ORPHAN_SHIFT_HOURS,
    };
  }
}

export function saveSuperAdminDefaults(
  defaults: SuperAdminDefaults
): SuperAdminDefaults {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(defaults));
  return defaults;
}
