import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { dateTime } from '../../lib/format';
import { Badge, Button, Card, ErrorBox, Field, Input, Notice, Select, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { EmailServiceView } from '@shared/types';

/** Connects SendGrid or another mail server. The key can be replaced here but is never shown again. */
export function EmailServiceCard() {
  const { user, config } = useAuth();
  const { data, loading, error, reload } = useApi<EmailServiceView>('/admin/email');
  const [f, setF] = useState({ service: 'SENDGRID' as EmailServiceView['service'], key: '', fromEmail: '', fromName: '', host: '', port: 587, user: '' });
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAction();
  const test = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  useEffect(() => {
    if (data) setF({ service: data.service, key: '', fromEmail: data.fromEmail, fromName: data.fromName || config?.platformName || '', host: data.host, port: data.port, user: data.user });
  }, [data, config?.platformName]);
  if (error) return <Card title="Email service" className="mb-6"><ErrorBox message={error} onRetry={reload} /></Card>;
  if (loading && !data) return <Card title="Email service" className="mb-6"><Skeleton as="lines" n={3} /></Card>;
  if (!data) return null;

  const sendGrid = f.service === 'SENDGRID';
  // A saved key belongs to the service it was entered for.
  const keep = data.keySaved && !data.keyUnreadable && f.service === data.service && (sendGrid || (f.host === data.host && Number(f.port) === data.port && f.user === data.user));
  const submit = async () => {
    const { service, key, fromEmail, fromName, host, port, user: name } = f;
    const r = await save.run(() => api.put<EmailServiceView & { problem: string | null }>('/admin/email', { service, key: key || undefined, fromEmail, fromName, ...(sendGrid ? {} : { host, port, user: name }) }));
    if (!r) return;
    setProblem(r.problem);
    toast(r.problem ? 'Saved, but the email service did not accept it' : 'Email service connected');
    reload();
  };
  const remove = async () => {
    if ((await confirm({ title: 'Remove these email settings?', body: 'The saved key is deleted. Emails stop unless the server has its own email settings.', confirmLabel: 'Remove', danger: true })) === null) return;
    if (await save.run(() => api.delete('/admin/email'))) { setProblem(null); toast('Email settings removed'); reload(); }
  };
  return (
    <Card title="Email service" className="mb-6" actions={<Badge color={data.keyUnreadable || problem ? 'red' : data.source === 'NONE' ? 'amber' : 'green'}>{data.keyUnreadable || problem ? 'Needs attention' : data.source === 'NONE' ? 'Not connected' : 'Connected'}</Badge>}>
      {dialog}
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <p className="text-sm text-muted">Used for password resets, email verification and notifications.</p>
        {data.keyUnreadable && <Notice tone="amber">The saved key can no longer be read because the server's secret changed. Enter it again.</Notice>}
        {data.source === 'SERVER' && <Notice>Email works with settings from the server. Saving here replaces them.</Notice>}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Email provider"><Select value={f.service} onChange={(e) => setF({ ...f, service: e.target.value as typeof f.service, key: '' })}><option value="SENDGRID">SendGrid</option><option value="SMTP">Other mail server (SMTP)</option></Select></Field>
          {!sendGrid && <>
            <Field label="Server name" error={save.fieldErrors.host}><Input value={f.host} placeholder="smtp.example.com" onChange={(e) => setF({ ...f, host: e.target.value })} /></Field>
            <Field label="Port" error={save.fieldErrors.port}><Input type="number" min={1} max={65535} value={f.port} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} /></Field>
            <Field label="Username" error={save.fieldErrors.user}><Input value={f.user} autoComplete="off" onChange={(e) => setF({ ...f, user: e.target.value })} /></Field>
          </>}
          <Field label={sendGrid ? 'SendGrid API key' : 'Password'} error={save.fieldErrors.key} hint={keep ? 'Leave empty to keep the saved one.' : undefined}>
            <Input type="password" autoComplete="new-password" value={f.key} placeholder={keep ? `••••••••${data.keyHint ?? ''}` : ''} onChange={(e) => setF({ ...f, key: e.target.value })} />
          </Field>
          <Field label="Sender email" error={save.fieldErrors.fromEmail} hint={sendGrid ? 'Verify this address in SendGrid first, under Settings > Sender Authentication.' : undefined}><Input type="email" value={f.fromEmail} onChange={(e) => setF({ ...f, fromEmail: e.target.value })} /></Field>
          <Field label="Sender name" error={save.fieldErrors.fromName}><Input value={f.fromName} maxLength={80} onChange={(e) => setF({ ...f, fromName: e.target.value })} /></Field>
        </div>
        <ErrorBox message={save.error ?? problem ?? test.error} />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" busy={save.busy} disabled={!f.fromEmail || !f.fromName || (!f.key && !keep && (sendGrid || Boolean(f.user)))}>Save email settings</Button>
          {data.source !== 'NONE' && <Button type="button" variant="secondary" busy={test.busy} onClick={async () => { const r = await test.run(() => api.post<{ sentTo: string }>('/admin/email/test')); if (r) toast(`Test email sent to ${r.sentTo}`); }}>Send me a test email</Button>}
          {data.source === 'SAVED' && <Button type="button" variant="ghost" onClick={remove}>Remove</Button>}
        </div>
        <p className="text-xs text-muted">{data.updatedAt ? `Last changed ${dateTime(data.updatedAt)}. ` : ''}The key is stored encrypted and never shown again. A test goes to {user?.email}.</p>
      </form>
    </Card>
  );
}
