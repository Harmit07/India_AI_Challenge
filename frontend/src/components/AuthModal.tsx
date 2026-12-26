import { X } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { User } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  onAuthSuccess: (token: string, user: User) => void;
}

export function AuthModal({ open, onClose, onAuthSuccess }: Props) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.signup(email, password, name);
      onAuthSuccess(res.token, res.user);
      onClose();
      setName('');
      setEmail('');
      setPassword('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1a1d1a]/30 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="kb-card anim-modal w-full max-w-sm overflow-hidden p-6">
        <div className="flex items-center justify-between">
          <h2 id="auth-modal-title" className="text-[17px] font-semibold text-[#1a1d1a]">
            {mode === 'login' ? 'Welcome back' : 'Create account'}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1 text-[#8e8e93] transition hover:bg-[#f2f2f7] hover:text-black"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 rounded-lg bg-[rgba(118,118,128,0.12)] p-0.5 text-[12.5px]">
          {(['login', 'signup'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={`rounded-md py-1.5 font-medium transition-all ${
                mode === m
                  ? 'bg-white text-[#1a1d1a] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-[#646862]'
              }`}
            >
              {m === 'login' ? 'Sign in' : 'Sign up'}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-4 space-y-3">
          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#4d514b]" htmlFor="auth-name">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[#d1d5db] bg-white px-3 py-2 text-[13.5px] focus:border-[#007aff] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[#4d514b]" htmlFor="auth-email">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[#d1d1d6] bg-white px-3 py-2 text-[13.5px] focus:border-[#007aff] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[#4d514b]" htmlFor="auth-pass">
              Password
            </label>
            <input
              id="auth-pass"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[#d1d1d6] bg-white px-3 py-2 text-[13.5px] focus:border-[#007aff] focus:outline-none"
            />
          </div>

          {error && <p role="alert" className="text-[12.5px] text-[#c83a32]">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#007aff] py-2.5 text-[13.5px] font-semibold text-white transition hover:bg-[#0066d6] disabled:opacity-50"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div className="mt-5 flex items-center justify-between border-t border-[#e5e5ea] pt-3.5 text-[12px] text-[#8e8e93]">
          <span>Demo accounts:</span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setEmail('fan@krikbuzz.live');
                setPassword('Fan@123');
              }}
              className="font-medium text-[#007aff] hover:underline"
            >
              Fan
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setEmail('admin@krikbuzz.live');
                setPassword('Admin@123');
              }}
              className="font-medium text-[#007aff] hover:underline"
            >
              Admin
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
