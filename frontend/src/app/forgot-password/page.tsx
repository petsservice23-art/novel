'use client';

import { useState } from 'react';
import Link from 'next/link';
import axios from 'axios';
import { toast } from 'react-hot-toast';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim();
    if (!cleaned || !cleaned.includes('@')) {
      setErrorMsg('Please enter a valid email address');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const res = await axios.post('/api/auth/forgot-password', { email: cleaned });
      setSent(true);
      toast.success(res.data?.message || 'Reset link sent!');
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Could not process reset request';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '32px 20px',
      background: '#0d0f12',
      color: '#f3f4f6',
      fontFamily: 'Inter, system-ui, sans-serif'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '440px',
        background: '#14171d',
        border: '1px solid #262b36',
        borderRadius: '16px',
        padding: '32px 28px',
        boxShadow: '0 20px 50px rgba(0, 0, 0, 0.35)'
      }}>
        <div style={{ marginBottom: '22px' }}>
          <Link href="/" prefetch={false} style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '18px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#a78bfa', display: 'inline-block' }} />
            <span style={{ fontSize: '16px', fontWeight: '800', color: '#ffffff' }}>SegyeNovels</span>
          </Link>
          <h1 style={{ fontSize: '24px', fontWeight: '800', color: '#ffffff', margin: '0 0 8px' }}>
            Reset your password
          </h1>
          <p style={{ fontSize: '14px', color: '#9ca3af', lineHeight: '1.5', margin: 0 }}>
            Enter the email address associated with your account and we&apos;ll send you a reset link.
          </p>
        </div>

        {sent ? (
          <div style={{
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            borderRadius: '12px',
            padding: '18px',
            marginBottom: '20px'
          }}>
            <p style={{ color: '#34d399', fontWeight: '700', fontSize: '14px', margin: '0 0 6px' }}>
              Check your inbox
            </p>
            <p style={{ color: '#cbd5e1', fontSize: '13px', lineHeight: '1.5', margin: 0 }}>
              If an account exists for <strong>{email}</strong>, a password reset link (valid for 15 minutes) has been sent. Please check Spam/Promotions if you don&apos;t see it shortly.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#e2e8f0', marginBottom: '6px' }}>
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="you@example.com"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  background: '#161920',
                  border: errorMsg ? '1px solid #ef4444' : '1px solid #2a313d',
                  color: '#ffffff',
                  fontSize: '14px',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
              {errorMsg && (
                <p style={{ color: '#ef4444', fontSize: '12px', marginTop: '6px', lineHeight: '1.4' }}>
                  {errorMsg}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '8px',
                background: '#8e6baf',
                color: '#ffffff',
                border: 'none',
                fontSize: '14px',
                fontWeight: '700',
                cursor: isSubmitting ? 'wait' : 'pointer',
                opacity: isSubmitting ? 0.75 : 1
              }}
            >
              {isSubmitting ? 'Sending Reset Link...' : 'Send Reset Link'}
            </button>
          </form>
        )}

        <div style={{ marginTop: '22px', display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#94a3b8' }}>
          <Link href="/login" prefetch={false} style={{ color: '#a78bfa', fontWeight: '600', textDecoration: 'none' }}>
            ← Back to Sign In
          </Link>
          <Link href="/support" prefetch={false} style={{ color: '#94a3b8', textDecoration: 'none' }}>
            Need help?
          </Link>
        </div>
      </div>
    </div>
  );
}
