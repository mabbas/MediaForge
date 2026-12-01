import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Lock, Mail, Building, AlertCircle, ArrowRight, Loader2 } from 'lucide-react';

export const LoginView: React.FC = () => {
  const { login, error, clearError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setIsSubmitting(true);
    clearError();

    try {
      await login({
        email: email.trim(),
        password,
        tenant_slug: tenantSlug.trim() || undefined,
      });
    } catch {
      // Handled by AuthContext
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-screen flex items-center justify-center bg-canvas p-6 select-none">
      <div className="w-full max-w-[420px] mf-panel p-6 shadow-raise">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-kpi flex items-center justify-center font-display font-bold text-sm text-white">
            MF
          </div>
          <div>
            <h2 className="font-display text-[18px] font-bold text-ink-900 leading-tight">MediaForge</h2>
            <p className="text-[12px] text-ink-500">Sign in to your desktop workspace</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 mf-alert-danger flex items-start gap-2 text-[12.5px]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Sign-in failed. </span>
              {error}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mf-label">Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="system@grabitdown.local"
                className="mf-input pl-9"
              />
            </div>
          </div>

          <div>
            <label className="mf-label">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="mf-input pl-9"
              />
            </div>
          </div>

          <div>
            <label className="mf-label">
              Tenant <span className="font-normal text-ink-400">(optional)</span>
            </label>
            <div className="relative">
              <Building className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="text"
                value={tenantSlug}
                onChange={(e) => setTenantSlug(e.target.value)}
                placeholder="default"
                className="mf-input pl-9"
              />
            </div>
          </div>

          <button type="submit" disabled={isSubmitting} className="mf-btn-primary w-full h-9 mt-1">
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Signing in…
              </>
            ) : (
              <>
                Sign in
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <p className="mt-5 text-center text-[11.5px] text-ink-400">
          Local API · <code className="text-ink-600">127.0.0.1:58000</code>
        </p>
      </div>
    </div>
  );
};
