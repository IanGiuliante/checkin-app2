import type { Holiday } from '../../domain/models';

export interface HolidayRepo {
  /** Lista combinada: feriados/días laborales globales (SuperAdmin) + fechas especiales de la empresa. */
  listByCompany(companyId: string): Promise<Holiday[]>;
  /** Lista únicamente las fechas globales administradas por SuperAdmin. */
  listGlobal(): Promise<Holiday[]>;
  /** Crea o actualiza una fecha especial propia de la empresa (Admin). */
  upsert(companyId: string, holiday: Holiday): Promise<Holiday>;
  /** Elimina una fecha especial propia de la empresa (Admin). */
  remove(companyId: string, holidayId: string): Promise<void>;
  /** Crea o actualiza un feriado o día laboral global (SuperAdmin). */
  upsertGlobal(holiday: Holiday): Promise<Holiday>;
  /** Elimina un feriado o día laboral global (SuperAdmin). */
  removeGlobal(holidayId: string): Promise<void>;
}
