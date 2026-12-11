'use client';
import { useState,type FormEvent } from 'react';
import Link from 'next/link';
import { send } from './api';
export default function AuthForm({mode,onDone,loggedIn=false}:{mode:'setup'|'login'|'register';onDone:()=>Promise<void>;loggedIn?:boolean}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');const creating=mode!=='login';
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));setBusy(true);setError('');try{await send('/api/auth',{...values,action:mode});await onDone();}catch(error){setError((error as Error).message);}finally{setBusy(false);}}
  return <div className="auth-shell"><div className="auth-intro"><Link href="/" className="wordmark">AI<span>ccountants</span></Link><p className="eyebrow">FINANCE OPERATIONS, WITH A SOURCE TRAIL</p><h1>Your team.<br/>Your books.<br/><em>A clearer picture.</em></h1><p>Ten accounting roles, shared source controls, and decisions that stay with you.</p><div className="auth-note">01 <span>Your workspace</span> <b>→</b> 10 <span>AI team members</span></div></div>
  <section className="auth-card"><span className="eyebrow">{creating?'CREATE YOUR ACCOUNT':'WELCOME BACK'}</span><h2>{creating?'Create account':'Sign in to your workspace'}</h2><p>{creating?'Create an owner account with its own private workspace. Your existing accounts and workspaces will remain unchanged.':'Access your team, connections, and run history.'}</p><form onSubmit={submit}>
    {creating&&<label>Company name<input name="company" required minLength={2} maxLength={100} autoComplete="organization"/></label>}
    <label>Email<input name="email" type="email" required maxLength={254} autoComplete="username"/></label>
    <label>Password<input name="password" type="password" required minLength={12} maxLength={256} autoComplete={creating?'new-password':'current-password'}/></label>
    {creating&&<><small className="muted">Use at least 12 characters.</small><label>Setup token<input name="token" type="password" required minLength={20} maxLength={256} autoComplete="off"/></label><small className="muted">Use APP_SETUP_TOKEN from this installation’s .env file. This authorizes a new workspace; it does not grant access to someone else’s workspace.</small></>}
    {error&&<div className="notice error" role="alert">{error}</div>}
    <button className="primary wide" disabled={busy}>{busy?'Please wait…':creating?'Create account →':'Sign in →'}</button>
  </form><div className="auth-links">{creating?<span>Already have an account? <Link href="/login">Sign in</Link></span>:<span>Need a new account? <Link href="/signup">Create account</Link></span>}{loggedIn&&<Link href="/">← Back to your current workspace</Link>}</div></section></div>;
}
