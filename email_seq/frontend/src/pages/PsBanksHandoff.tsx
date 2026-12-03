import React, { useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Send } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { PS_BANKS_URL, savePendingAudience } from '../services/psBanks';
import type { User } from '../types';

/** The ps_banks backend sends the signed-in user as base64url(JSON). */
function decodeUser(encoded: string | null): User | null {
  if (!encoded) return null;
  try {
    const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
    const parsed = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    if (parsed && typeof parsed === 'object') return parsed as User;
  } catch {
    /* fall back to a generic user below */
  }
  return null;
}

const FALLBACK_USER: User = {
  id: 'ps_banks',
  first_name: 'ps_banks',
  last_name: 'Console',
  email: 'ps_banks@localhost',
};

/**
 * Landing page for "Run campaign" in ps_banks: /ps-banks/handoff#token=…&list=…
 *
 * The session token arrives in the URL *fragment* (never sent to any server).
 * We store it exactly as the normal login does, remember the audience, and
 * replace this history entry so the token does not stay in the address bar or
 * the back-button history.
 */
export const PsBanksHandoff: React.FC = () => {
  const navigate = useNavigate();
  const params = useMemo(() => new URLSearchParams(window.location.hash.replace(/^#/, '')), []);
  const token = params.get('token');
  const listId = params.get('list');
  const error =
    !token || !listId
      ? 'This link is missing its sign-in token or audience. Start again from ps_banks with “Run campaign”.'
      : null;

  useEffect(() => {
    if (!token || !listId) return;
    useAuthStore.getState().login(token, decodeUser(params.get('user')) ?? FALLBACK_USER);
    savePendingAudience({
      listId,
      name: params.get('name') || 'ps_banks audience',
      count: Number(params.get('count')) || 0,
    });
    navigate('/sequences?audience=1', { replace: true });
  }, [navigate, params, token, listId]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4 text-center">
      <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-lg bg-primary-600">
        <Send className="h-6 w-6 text-white" />
      </div>
      {error ? (
        <>
          <p className="max-w-md text-sm text-gray-700">{error}</p>
          <div className="mt-6 flex gap-4 text-sm font-semibold">
            <a href={PS_BANKS_URL} className="text-primary-600 hover:underline">← Back to ps_banks</a>
            <Link to="/login" className="text-gray-600 hover:underline">Sign in here instead</Link>
          </div>
        </>
      ) : (
        <>
          <LoadingSpinner size={32} />
          <p className="mt-4 text-sm text-gray-600">Preparing your campaign audience…</p>
        </>
      )}
    </div>
  );
};
