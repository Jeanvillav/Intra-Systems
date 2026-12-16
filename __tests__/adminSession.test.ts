import {
  createAdminSessionToken,
  isAdminPasswordValid,
  verifyAdminSessionToken,
} from '../src/lib/adminSession';

describe('admin session', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, ADMIN_PASSWORD: 'correct-horse', ADMIN_SESSION_SECRET: 'secret-1' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('rejects the old fixed cookie value', () => {
    expect(verifyAdminSessionToken('authenticated')).toBe(false);
  });

  it('accepts a freshly signed token', () => {
    const token = createAdminSessionToken();
    expect(verifyAdminSessionToken(token)).toBe(true);
  });

  it('rejects a tampered or expired token', () => {
    const token = createAdminSessionToken()!;
    const [, exp, sig] = token.split('.');
    expect(verifyAdminSessionToken(`admin.${Number(exp) + 1000}.${sig}`)).toBe(false);
    const old = createAdminSessionToken(Date.now() - 8 * 24 * 60 * 60 * 1000);
    expect(verifyAdminSessionToken(old)).toBe(false);
  });

  it('rejects tokens signed with another secret', () => {
    const token = createAdminSessionToken();
    process.env.ADMIN_SESSION_SECRET = 'secret-2';
    expect(verifyAdminSessionToken(token)).toBe(false);
  });

  it('checks the password and has no default fallback', () => {
    expect(isAdminPasswordValid('correct-horse')).toBe(true);
    expect(isAdminPasswordValid('kevin123')).toBe(false);
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_SESSION_SECRET;
    expect(isAdminPasswordValid('kevin123')).toBe(false);
    expect(createAdminSessionToken()).toBeNull();
  });
});
