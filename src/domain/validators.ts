import {
  BASE_MODES,
  OVERTIME_ROUNDING,
  OVERTIME_TRIGGERS,
  PAY_PERIODS,
  WEEKDAY_KEYS,
  WEEKDAY_LABELS,
} from './constants';
import type {
  Branch,
  Company,
  Employee,
  Holiday,
  PayrollRules,
  WeeklySchedule,
} from './models';

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(String(pin || ''));
}

export function isValidTimeHHMM(val: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(val || ''));
}

export function isValidDateYYYYMMDD(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(val || ''));
}

export function validateCompany(company: Partial<Company>): string[] {
  const errors: string[] = [];
  if (!company.name || company.name.trim().length < 2) {
    errors.push('El nombre de la empresa debe tener al menos 2 caracteres.');
  }
  if (!Number.isFinite(Number(company.plan?.maxBranches)) || Number(company.plan?.maxBranches) < 1) {
    errors.push('El límite de sucursales debe ser al menos 1.');
  }
  if (!Number.isFinite(Number(company.plan?.maxEmployees)) || Number(company.plan?.maxEmployees) < 1) {
    errors.push('El límite de empleados debe ser al menos 1.');
  }
  return errors;
}

export function validateBranch(branch: Partial<Branch>): string[] {
  const errors: string[] = [];
  if (!branch.name || branch.name.trim().length < 2) {
    errors.push('El nombre de la sucursal es obligatorio.');
  }
  if (branch.scheduleRef) {
    if (!isValidTimeHHMM(branch.scheduleRef.openTime)) {
      errors.push('La hora de apertura debe tener formato HH:mm.');
    }
    if (!isValidTimeHHMM(branch.scheduleRef.closeTime)) {
      errors.push('La hora de cierre debe tener formato HH:mm.');
    }
    if (Number(branch.scheduleRef.toleranceMinutes) < 0) {
      errors.push('La tolerancia en minutos no puede ser negativa.');
    }
    if (Number(branch.scheduleRef.maxDailyHoursAlert) <= 0) {
      errors.push('El tope de alerta diaria debe ser mayor a 0.');
    }
  }
  return errors;
}

export function validatePayrollRules(rules?: Partial<PayrollRules> | null): string[] {
  const errors: string[] = [];
  if (!rules) {
    errors.push('Las reglas de liquidación son obligatorias.');
    return errors;
  }
  if (!Object.values(PAY_PERIODS).includes(rules.payPeriod as never)) {
    errors.push('Período de pago inválido.');
  }
  if (!Object.values(BASE_MODES).includes(rules.baseMode as never)) {
    errors.push('Modalidad base inválida.');
  }
  if (Number(rules.baseAmount) < 0) {
    errors.push('El monto base no puede ser negativo.');
  }
  if (!Object.values(OVERTIME_TRIGGERS).includes(rules.overtimeTrigger as never)) {
    errors.push('Regla de horas extras inválida.');
  }
  if (
    rules.overtimeTrigger !== OVERTIME_TRIGGERS.NINGUNO &&
    Number(rules.overtimeLimitHours) <= 0
  ) {
    errors.push('El tope de horas extras debe ser mayor a 0.');
  }
  if (Number(rules.overtimeRate) < 0 || Number(rules.sundayHolidayRate) < 0) {
    errors.push('Las tarifas de extras y domingos/feriados no pueden ser negativas.');
  }
  if (!Object.values(OVERTIME_ROUNDING).includes(rules.overtimeRounding as never)) {
    errors.push('Modo de redondeo de horas extras inválido.');
  }
  return errors;
}

export function validateWeeklySchedule(schedule?: WeeklySchedule | null): string[] {
  const errors: string[] = [];
  if (!schedule) return errors;

  for (const day of WEEKDAY_KEYS) {
    const slots = schedule[day];
    if (!Array.isArray(slots)) {
      errors.push(`Grilla inválida para ${WEEKDAY_LABELS[day]}.`);
      continue;
    }
    if (slots.length > 2) {
      errors.push(`${WEEKDAY_LABELS[day]} admite como máximo 2 franjas horarias.`);
    }
    for (const slot of slots) {
      if (!isValidTimeHHMM(slot.start) || !isValidTimeHHMM(slot.end)) {
        errors.push(
          `Horario inválido en ${WEEKDAY_LABELS[day]} (usar formato HH:mm).`
        );
      } else if (slot.start === slot.end) {
        errors.push(
          `La hora de inicio y fin no pueden ser iguales en ${WEEKDAY_LABELS[day]}.`
        );
      }
    }
  }
  return errors;
}

export function validateEmployee(
  employee: Partial<Employee>,
  options: { requirePin?: boolean; rawPin?: string } = {}
): string[] {
  const { requirePin = false, rawPin = '' } = options;
  const errors: string[] = [];
  if (!employee.fullName || employee.fullName.trim().length < 2) {
    errors.push('El nombre completo es obligatorio.');
  }
  if (!employee.dni || !/^\d{6,10}$/.test(String(employee.dni).trim())) {
    errors.push('El DNI debe tener entre 6 y 10 dígitos numéricos.');
  }
  if (!employee.defaultBranchId) {
    errors.push('Debés seleccionar una sucursal por defecto.');
  }
  if (
    employee.email &&
    employee.email.trim().length > 0 &&
    !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(employee.email.trim())
  ) {
    errors.push('El correo electrónico del empleado no tiene un formato válido.');
  }
  if (requirePin && !isValidPin(rawPin)) {
    errors.push('El PIN debe tener exactamente 4 dígitos numéricos.');
  }
  errors.push(...validatePayrollRules(employee.payrollRules));
  errors.push(...validateWeeklySchedule(employee.weeklySchedule));
  return errors;
}

export function validateHoliday(holiday: Partial<Holiday>): string[] {
  const errors: string[] = [];
  if (!isValidDateYYYYMMDD(holiday.date || '')) {
    errors.push('La fecha debe tener formato AAAA-MM-DD.');
  }
  if (!holiday.name || holiday.name.trim().length < 2) {
    errors.push('El nombre del feriado es obligatorio.');
  }
  return errors;
}
