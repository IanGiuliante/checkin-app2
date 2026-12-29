import { useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, MessageCircle } from 'lucide-react';
import Modal from '../../shared/components/Modal';
import Button from '../../shared/components/Button';
import { invitationRepo } from '../../services';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../shared/components/ToastProvider';
import {
  DEFAULT_INVITATION_EXPIRY_DAYS,
  PLAN_TEMPLATES,
  getPlanTemplateById,
} from '../../domain/constants';
import { createInvitationDTO, type Invitation } from '../../domain/models';
import { nowTucumanISO } from '../../utils/timezone';

interface InviteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated?: (invitation: Invitation) => void;
}

function InviteModal({ isOpen, onClose, onCreated }: InviteModalProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [planId, setPlanId] = useState<string>('pro');
  const [customBranches, setCustomBranches] = useState(3);
  const [customEmployees, setCustomEmployees] = useState(25);
  const [expiryDays, setExpiryDays] = useState(DEFAULT_INVITATION_EXPIRY_DAYS);
  const [saving, setSaving] = useState(false);

  const [createdInvite, setCreatedInvite] = useState<Invitation | null>(null);
  const [copied, setCopied] = useState(false);

  const inviteUrl = createdInvite
    ? `${window.location.origin}/onboarding/${createdInvite.token}`
    : '';

  const resetAndClose = () => {
    setBusinessName('');
    setEmail('');
    setPlanId('pro');
    setCustomBranches(3);
    setCustomEmployees(25);
    setExpiryDays(DEFAULT_INVITATION_EXPIRY_DAYS);
    setCreatedInvite(null);
    setCopied(false);
    onClose();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;

    const tpl = getPlanTemplateById(planId);
    const maxBranches = tpl ? tpl.maxBranches : Math.max(1, Number(customBranches));
    const maxEmployees = tpl
      ? tpl.maxEmployees
      : Math.max(1, Number(customEmployees));
    const planName = tpl ? tpl.name : 'Personalizado';
    const trialDays = tpl ? tpl.trialDays : 14;
    const monthlyPriceLabel = tpl ? tpl.monthlyPriceLabel : 'A convenir';

    const expiresAt = new Date(
      Date.now() + Math.max(1, Number(expiryDays)) * 24 * 60 * 60 * 1000
    ).toISOString();

    const dto = createInvitationDTO({
      createdBy: user.id,
      suggestedBusinessName: businessName.trim(),
      suggestedEmail: email.trim().toLowerCase(),
      planTemplateId: tpl ? tpl.id : 'custom',
      planName,
      plan: { maxBranches, maxEmployees },
      trialDays,
      monthlyPriceLabel,
      createdAt: nowTucumanISO(),
      expiresAt,
    });

    setSaving(true);
    try {
      const saved = await invitationRepo.create(dto);
      setCreatedInvite(saved);
      showToast('Enlace de invitación generado', 'success');
      onCreated?.(saved);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo generar la invitación',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      showToast('Enlace copiado al portapapeles', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('No se pudo copiar automáticamente', 'error');
    }
  };

  const whatsappShareUrl = createdInvite
    ? `https://wa.me/?text=${encodeURIComponent(
        `¡Hola! Te comparto el enlace de alta para activar ${
          createdInvite.suggestedBusinessName || 'tu negocio'
        } en LABORO (Plan ${createdInvite.planName}): ${inviteUrl}`
      )}`
    : '#';

  return (
    <Modal
      isOpen={isOpen}
      onClose={resetAndClose}
      title={createdInvite ? 'Invitación generada' : 'Crear Invitación'}
      maxWidthClass="max-w-lg"
    >
      {createdInvite ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
            <p className="font-semibold text-sm">
              Enlace listo para {createdInvite.suggestedBusinessName || 'nuevo negocio'}
            </p>
            <p className="mt-1">
              Plan <strong>{createdInvite.planName}</strong> · Hasta{' '}
              <strong>{createdInvite.plan.maxBranches}</strong> sucursal(es) y{' '}
              <strong>{createdInvite.plan.maxEmployees}</strong> operarios · Uso único.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-prussian">
              Enlace de onboarding
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={inviteUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 rounded-lg border border-border bg-canvas px-3 py-2 font-mono text-xs text-prussian"
              />
              <Button
                type="button"
                onClick={() => void handleCopy()}
                className="bg-accent hover:bg-accent-hover text-white shrink-0"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copiado' : 'Copiar'}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <div className="flex items-center gap-2">
              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Compartir por WhatsApp
              </a>
              <a
                href={inviteUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold text-prussian hover:bg-slate-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Abrir enlace
              </a>
            </div>
            <Button type="button" variant="outline" onClick={resetAndClose}>
              Cerrar
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">
              Nombre sugerido del negocio
            </label>
            <input
              type="text"
              required
              placeholder="Ej: Distribuidora Norte"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full border border-border rounded-lg px-3.5 py-2.5 text-sm text-prussian focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700">
              Email sugerido del administrador
            </label>
            <input
              type="email"
              placeholder="admin@empresa.com (opcional)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-border rounded-lg px-3.5 py-2.5 text-sm text-prussian focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">
                Plantilla de Plan
              </label>
              <select
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
                className="w-full border border-border rounded-lg px-3.5 py-2.5 text-sm bg-white text-prussian focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent"
              >
                {PLAN_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name} ({tpl.maxBranches} suc. / {tpl.maxEmployees} op.)
                  </option>
                ))}
                <option value="custom">Personalizado</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700">
                Vigencia del enlace (días)
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={expiryDays}
                onChange={(e) => setExpiryDays(Number(e.target.value))}
                className="w-full border border-border rounded-lg px-3.5 py-2.5 text-sm text-prussian focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent"
              />
            </div>
          </div>

          {planId === 'custom' && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-canvas p-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-700">
                  Máx. Sucursales
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={customBranches}
                  onChange={(e) => setCustomBranches(Number(e.target.value))}
                  className="w-full border border-border rounded-lg px-3 py-2 text-sm bg-white text-prussian"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-slate-700">
                  Máx. Operarios
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={customEmployees}
                  onChange={(e) => setCustomEmployees(Number(e.target.value))}
                  className="w-full border border-border rounded-lg px-3 py-2 text-sm bg-white text-prussian"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 mt-2">
            <Button type="button" variant="outline" onClick={resetAndClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="bg-accent hover:bg-accent-hover text-white"
            >
              {saving ? 'Generando...' : 'Generar enlace'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default InviteModal;
