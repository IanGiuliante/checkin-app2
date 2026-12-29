import { collection, getCountFromServer } from 'firebase/firestore';
import { firebaseAuth, firebaseDb } from './firebaseApp';
import { branchRepo } from './branchRepo';
import type { GlobalBranchTerminal, SystemRepo } from '../../contracts';
import { nowTucumanISO } from '../../../utils/timezone';

export const systemRepo: SystemRepo = {
  async checkHealth() {
    const start = performance.now();
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID || 'firebase-spark';
    const authOk = Boolean(firebaseAuth.currentUser);
    try {
      await getCountFromServer(collection(firebaseDb, 'companies'));
      const latency = Math.round(performance.now() - start);
      return {
        provider: 'firebase',
        authOk,
        databaseOk: true,
        databaseLatencyMs: latency,
        checkedAt: nowTucumanISO(),
        targetLabel: `Firebase Spark (${projectId})`,
      };
    } catch (err) {
      return {
        provider: 'firebase',
        authOk,
        databaseOk: false,
        databaseLatencyMs: null,
        checkedAt: nowTucumanISO(),
        targetLabel: `Firebase Spark (${projectId})`,
        errorMessage:
          err instanceof Error ? err.message : 'No se pudo consultar Firestore.',
      };
    }
  },

  async listAllTerminals(companies) {
    const results = await Promise.all(
      companies.map(async (company) => {
        try {
          const branches = await branchRepo.listByCompany(company.id);
          return branches.map<GlobalBranchTerminal>((branch) => ({
            company,
            branch,
          }));
        } catch {
          return [];
        }
      })
    );
    return results.flat();
  },
};
