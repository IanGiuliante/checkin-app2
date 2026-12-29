import type {
  Company,
  Invitation,
  SuperAdminDefaults,
  UserProfile,
} from '../../domain/models';

export interface CompleteOnboardingParams {
  token: string;
  businessName: string;
  adminName: string;
  email: string;
  password: string;
  defaults?: Partial<SuperAdminDefaults>;
}

export interface CompleteOnboardingResult {
  user: UserProfile;
  company: Company;
}

export interface InvitationRepo {
  listAll(): Promise<Invitation[]>;
  getByToken(token: string): Promise<Invitation | null>;
  create(invitation: Invitation): Promise<Invitation>;
  revoke(token: string): Promise<void>;
  remove(token: string): Promise<void>;
  completeOnboarding(
    params: CompleteOnboardingParams
  ): Promise<CompleteOnboardingResult>;
}
