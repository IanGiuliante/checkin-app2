import { apiRequest, tokenStore } from './apiClient';
import type { InvitationRepo } from '../../contracts';
import type { Invitation } from '../../../domain/models';

export const invitationRepo: InvitationRepo = {
  async listAll() {
    return apiRequest<Invitation[]>('/invitations');
  },

  async getByToken(token) {
    return apiRequest<Invitation | null>(`/onboarding/invites/${encodeURIComponent(token)}`);
  },

  async create(invitation) {
    return apiRequest<Invitation>('/invitations', {
      method: 'POST',
      body: invitation,
    });
  },

  async revoke(token) {
    await apiRequest<void>(`/invitations/${encodeURIComponent(token)}/revoke`, {
      method: 'PATCH',
    });
  },

  async remove(token) {
    await apiRequest<void>(`/invitations/${encodeURIComponent(token)}`, {
      method: 'DELETE',
    });
  },

  async completeOnboarding(params) {
    const res = await apiRequest<{
      accessToken: string;
      refreshToken?: string;
      user: Awaited<ReturnType<InvitationRepo['completeOnboarding']>>['user'];
      company: Awaited<ReturnType<InvitationRepo['completeOnboarding']>>['company'];
    }>('/onboarding/complete', {
      method: 'POST',
      body: params,
    });
    tokenStore.setTokens(res.accessToken, res.refreshToken);
    return { user: res.user, company: res.company };
  },
};
