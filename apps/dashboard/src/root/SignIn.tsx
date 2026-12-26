import { useState, type FormEvent, type ReactNode } from 'react';
import { access, sb } from './client';

// Password first, then the code from a phone app. The page says the same thing to everyone who is not the owner, so it gives nothing away.
const NO = 'That sign-in does not work here.';
// The picture arrives as raw SVG inside a link; a # in it would cut it short, so it is encoded first.
const picture = (qr: string) => (qr.includes('<svg') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.slice(qr.indexOf('<svg')))}` : qr);
type Step = { at: 'password' } | { at: 'code'; factor: string } | { at: 'setup'; factor: string; qr: string; secret: string };

export function SignIn({ onIn, notice }: { onIn: () => void; notice?: string }) {
  const [step, setStep] = useState<Step>({ at: 'password' }); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(notice ?? '');
  const run = (f: () => Promise<void>) => async (e: FormEvent) => { e.preventDefault(); setBusy(true); setErr(''); try { await f(); } catch (x) { setErr(x instanceof Error ? x.message : 'That did not work. Try again.'); } finally { setBusy(false); } };

  const first = run(async () => {
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No connection. Try again in a moment.' : NO);
    setPassword('');
    let a: { owner: boolean }; try { a = await access(); } catch { await sb.auth.signOut({ scope: 'local' }); throw new Error('Root could not be reached. Try again in a moment.'); }
    if (!a.owner) { await sb.auth.signOut({ scope: 'local' }); throw new Error(NO); }
    const f = await sb.auth.mfa.listFactors(); if (f.error) throw new Error('Your phone code could not be checked. Try again.');
    const ready = f.data.totp[0]; if (ready) return setStep({ at: 'code', factor: ready.id });
    for (const old of f.data.all.filter((x) => x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: old.id });   // a set-up that was started and never finished
    const n = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Root', issuer: 'Root' });
    if (n.error || n.data.type !== 'totp') throw new Error('Phone codes could not be set up. Try again.');
    setStep({ at: 'setup', factor: n.data.id, qr: n.data.totp.qr_code, secret: n.data.totp.secret });
  });
  const second = run(async () => {
    if (step.at === 'password') return;
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: step.factor, code: code.replace(/\D/g, '') });
    setCode(''); if (error) throw new Error('That code did not match. Wait for the next one and try again.');
    if (!(await access()).in) throw new Error(NO);
    onIn();
  });
  const box = (title: string, children: ReactNode, submit: (e: FormEvent) => void, button: string) => <form className="gate" onSubmit={submit}><h1>{title}</h1>{children}{err && <p className="bad" role="alert">{err}</p>}<button className="go" disabled={busy}>{busy ? 'Checking…' : button}</button></form>;
  const codeBox = <label>6-digit code<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} /></label>;

  if (step.at === 'password') return box('Sign in', <><label>Email<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label></>, first, 'Continue');
  if (step.at === 'code') return box('Code from your phone', <><p className="d">Open your authenticator app and type the code for Root.</p>{codeBox}</>, second, 'Enter');
  return box('Set up your phone', <><p className="d">You only do this once. In an authenticator app, such as Google Authenticator, add an account and scan this. Then type the code it shows.</p><img className="qr" src={picture(step.qr)} alt="Code to scan with your authenticator app" width={200} height={200} /><details><summary>Cannot scan it?</summary><p>Type this into the app instead: <b className="secret">{step.secret}</b></p></details>{codeBox}</>, second, 'Finish and enter');
}
