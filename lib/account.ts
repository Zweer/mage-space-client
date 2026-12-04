/** Account reads: Gem balance, credit ledger and user hydration data. */
import type { AuthManager } from './auth.js';
import type { HttpClient } from './http.js';
import { unwrapResult } from './rsc.js';
import type {
  CreditBalanceBreakdown,
  CreditPage,
  ListCreditsOptions,
  UserHydrationData,
} from './types.js';

const ACCOUNT_PATH = '/creations';
const DEFAULT_LIMIT = 10;

export class AccountService {
  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthManager,
  ) {}

  /** Current Gem balance. */
  async getBalance(): Promise<number> {
    const session = await this.auth.getSession();
    const { data } = await this.http.callAction<number>({
      action: 'getCreditBalance',
      path: ACCOUNT_PATH,
      args: [],
      session,
    });
    return data;
  }

  /** Gem balance split into membership / purchased / referral Gems. */
  async getBalanceBreakdown(): Promise<CreditBalanceBreakdown> {
    const session = await this.auth.getSession();
    const { data } = await this.http.callAction<CreditBalanceBreakdown>({
      action: 'getCreditBalanceBreakdown',
      path: ACCOUNT_PATH,
      args: [],
      session,
    });
    return unwrapResult<CreditBalanceBreakdown>(data);
  }

  /** Paginated ledger of Gem movements, newest first. */
  async listCredits(opts: ListCreditsOptions = {}): Promise<CreditPage> {
    const [uid, session] = await Promise.all([this.auth.getUserId(), this.auth.getSession()]);
    const { data } = await this.http.callAction<CreditPage>({
      action: 'getCreditsPaginated',
      path: ACCOUNT_PATH,
      args: [uid, opts.limit ?? DEFAULT_LIMIT, opts.offset ?? 0, opts.direction ?? 'all'],
      session,
    });
    return unwrapResult<CreditPage>(data);
  }

  /** The profile, settings, balance and membership bundle the web app loads at start-up. */
  async getUserHydrationData(): Promise<UserHydrationData> {
    const session = await this.auth.getSession();
    const { data } = await this.http.callAction<UserHydrationData>({
      action: 'getUserHydrationData',
      path: ACCOUNT_PATH,
      args: [{ recentCharacterIds: [] }],
      session,
    });
    return unwrapResult<UserHydrationData>(data);
  }
}
