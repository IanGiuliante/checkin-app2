import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

export interface SavedDevCredential {
  id: string;
  label: string;
  email: string;
  password: string;
  fromEnv?: boolean;
}

type CredentialScope = 'tenant' | 'superadmin';

const STORAGE_PREFIX = 'laboro_dev_quick_creds_';

function readStoredCredentials(scope: CredentialScope): SavedDevCredential[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${scope}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedDevCredential[]) : [];
  } catch {
    return [];
  }
}

function writeStoredCredentials(
  scope: CredentialScope,
  items: SavedDevCredential[]
): void {
  localStorage.setItem(`${STORAGE_PREFIX}${scope}`, JSON.stringify(items));
}

export function saveDevCredential(
  scope: CredentialScope,
  entry: { label: string; email: string; password: string }
): void {
  if (!import.meta.env.DEV) return;
  const email = entry.email.trim().toLowerCase();
  if (!email || !entry.password) return;
  const current = readStoredCredentials(scope);
  const filtered = current.filter((c) => c.email.toLowerCase() !== email);
  const next: SavedDevCredential[] = [
    ...filtered,
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: entry.label.trim() || 'Cuenta',
      email,
      password: entry.password,
    },
  ];
  writeStoredCredentials(scope, next);
}

function readEnvCredentials(scope: CredentialScope): SavedDevCredential[] {
  const list: SavedDevCredential[] = [];
  if (scope === 'tenant') {
    if (import.meta.env.VITE_DEV_ADMIN_EMAIL) {
      list.push({
        id: 'env-admin',
        label: 'Admin (.env)',
        email: import.meta.env.VITE_DEV_ADMIN_EMAIL,
        password: import.meta.env.VITE_DEV_ADMIN_PASSWORD || '',
        fromEnv: true,
      });
    }
    if (import.meta.env.VITE_DEV_KIOSK_EMAIL) {
      list.push({
        id: 'env-kiosk',
        label: 'Kiosco (.env)',
        email: import.meta.env.VITE_DEV_KIOSK_EMAIL,
        password: import.meta.env.VITE_DEV_KIOSK_PASSWORD || '',
        fromEnv: true,
      });
    }
  } else if (import.meta.env.VITE_DEV_SUPERADMIN_EMAIL) {
    list.push({
      id: 'env-superadmin',
      label: 'Super Admin (.env)',
      email: import.meta.env.VITE_DEV_SUPERADMIN_EMAIL,
      password: import.meta.env.VITE_DEV_SUPERADMIN_PASSWORD || '',
      fromEnv: true,
    });
  }
  return list;
}

interface DevQuickCredentialsProps {
  scope: CredentialScope;
  variant?: 'light' | 'dark';
  onSelect: (email: string, password: string) => void;
}

export function DevQuickCredentials({
  scope,
  variant = 'light',
  onSelect,
}: DevQuickCredentialsProps) {
  const [stored, setStored] = useState<SavedDevCredential[]>(() =>
    import.meta.env.DEV ? readStoredCredentials(scope) : []
  );
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState(
    scope === 'superadmin' ? 'Super Admin' : 'Admin'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  if (!import.meta.env.DEV) {
    return null;
  }

  const envCreds = readEnvCredentials(scope);
  const envEmails = new Set(envCreds.map((c) => c.email.toLowerCase()));
  const allItems = [
    ...envCreds,
    ...stored.filter((c) => !envEmails.has(c.email.toLowerCase())),
  ];

  const handleAdd = () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) return;
    saveDevCredential(scope, { label, email: cleanEmail, password });
    setStored(readStoredCredentials(scope));
    setEmail('');
    setPassword('');
    setAdding(false);
  };

  const handleRemove = (id: string) => {
    const next = stored.filter((c) => c.id !== id);
    writeStoredCredentials(scope, next);
    setStored(next);
  };

  const isDark = variant === 'dark';

  return (
    <div
      className={`mt-2 p-3 rounded-lg border text-xs flex flex-col gap-2 ${
        isDark
          ? 'bg-prussian border-white/10 text-slate-300'
          : 'bg-accent-soft border-border text-prussian'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className={`font-semibold ${isDark ? 'text-white' : 'text-prussian'}`}>
          Accesos rápidos (solo desarrollo local)
        </p>
        <button
          type="button"
          onClick={() => setAdding((prev) => !prev)}
          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer ${
            isDark
              ? 'bg-white/10 text-white hover:bg-white/20'
              : 'bg-white border border-border text-prussian hover:bg-slate-50'
          }`}
        >
          <Plus className="w-3 h-3" />
          {adding ? 'Cerrar' : 'Guardar'}
        </button>
      </div>

      {allItems.length === 0 && !adding && (
        <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Guardá tus cuentas de prueba acá (o en tu <code>.env</code> local) para
          tenerlas siempre a mano y autocompletar en 1 clic.
        </p>
      )}

      {allItems.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {allItems.map((item) => (
            <div
              key={item.id}
              className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 ${
                isDark
                  ? 'bg-prussian-light/80 border border-white/10'
                  : 'bg-white border border-border'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(item.email, item.password)}
                title="Clic para autocompletar"
                className="flex-1 text-left cursor-pointer min-w-0"
              >
                <span className="font-semibold">{item.label}:</span>{' '}
                <code className="break-all">{item.email}</code>
                {item.password && (
                  <>
                    {' '}
                    · Clave: <code>{item.password}</code>
                  </>
                )}
              </button>
              {!item.fromEnv && (
                <button
                  type="button"
                  onClick={() => handleRemove(item.id)}
                  title="Quitar acceso rápido"
                  className={`p-1 rounded cursor-pointer shrink-0 ${
                    isDark
                      ? 'text-slate-400 hover:text-red-300'
                      : 'text-slate-400 hover:text-rose-600'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {adding && (
        <div className="flex flex-col gap-2 pt-1 border-t border-current/10">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Etiqueta (ej. Admin, Kiosco)"
              className={`rounded px-2.5 py-1.5 text-xs border ${
                isDark
                  ? 'bg-prussian-light border-white/15 text-white placeholder-slate-400'
                  : 'bg-white border-border text-prussian'
              }`}
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.com"
              className={`rounded px-2.5 py-1.5 text-xs border ${
                isDark
                  ? 'bg-prussian-light border-white/15 text-white placeholder-slate-400'
                  : 'bg-white border-border text-prussian'
              }`}
            />
          </div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Contraseña"
              className={`flex-1 rounded px-2.5 py-1.5 text-xs border ${
                isDark
                  ? 'bg-prussian-light border-white/15 text-white placeholder-slate-400'
                  : 'bg-white border-border text-prussian'
              }`}
            />
            <button
              type="button"
              onClick={handleAdd}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                isDark
                  ? 'bg-white text-prussian hover:bg-slate-200'
                  : 'bg-accent text-white hover:bg-accent-hover'
              }`}
            >
              Agregar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
