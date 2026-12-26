import { useState } from 'react';
import { api } from '../lib/api';
import { useAction } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { Button, Card, ErrorBox, Field, Input, Modal, useToast } from './ui';
import type { PublicUser } from '@shared/types';

const RULE = 'At least 8 characters with a letter and a number';

/** Changes the signed-in person's own password. This device stays signed in, the others do not. */
export function ChangePasswordCard() {
  const { user, setUser } = useAuth();
  const askCurrent = !user?.roles.includes('SUPER_ADMIN');
  const [f, setF] = useState({ current: '', password: '', again: '' });
  const act = useAction();
  const toast = useToast();
  const differs = Boolean(f.again) && f.again !== f.password;
  return (
    <Card title="Change password">
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        const r = await act.run(() => api.post<{ token: string; user: PublicUser }>('/auth/change-password', { current: askCurrent ? f.current : undefined, password: f.password }));
        if (!r) return;
        localStorage.setItem('ph_token', r.token);
        setUser(r.user);
        setF({ current: '', password: '', again: '' });
        toast('Password changed. Your other devices were signed out.');
      }}>
        {askCurrent && <Field label="Current password"><Input type="password" required autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>}
        <Field label="New password" error={act.fieldErrors.password} hint={RULE}><Input type="password" required autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <Field label="New password again" error={differs ? 'The two passwords are not the same' : undefined}><Input type="password" required autoComplete="new-password" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} /></Field>
        <ErrorBox message={act.error} />
        <Button busy={act.busy} disabled={(askCurrent && !f.current) || !f.password || f.again !== f.password}>Change password</Button>
      </form>
    </Card>
  );
}

/** For super admins: gives another person a new password. */
export function SetPasswordDialog({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const act = useAction();
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title={`New password for ${user.name}`}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act.run(() => api.post(`/admin/users/${user.id}/password`, { password }))) { toast('Password changed'); onClose(); } }}>
        <p className="text-sm text-muted">They are signed out everywhere and told by email that the password changed. Give them the new password yourself.</p>
        <Field label="New password" error={act.fieldErrors.password} hint={RULE}><Input required autoComplete="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <ErrorBox message={act.error} />
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button busy={act.busy}>Set password</Button></div>
      </form>
    </Modal>
  );
}
