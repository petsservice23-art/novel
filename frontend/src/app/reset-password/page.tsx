'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import { useAuth } from '@/context/AuthContext';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, fetchUser } = useAuth();

  const token = searchParams.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const didClearSessionRef = useRef(false);

  useEffect(() => {
    if (token && user && !didClearSessionRef.current) {
      didClearSessionRef.current = true;
      axios.post('/api/auth/logout')
        .then(() => fetchUser())
        .catch(() => {});
    }
  }, [token, user, fetchUser]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setErrorMsg('Reset token is missing. Please request a new reset link.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const res = await axios.post('/api/auth/reset-password', { token, password });
      toast.success(res.data?.message || 'Password reset successfully! Please sign in.');
      await fetchUser();
      router.push('/login');
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Failed to reset password';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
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
          Choose a new password
        </h1>
        <p style={{ fontSize: '14px', color: '#9ca3af', lineHeight: '1.5', margin: 0 }}>
          Enter a new password (minimum 8 characters) for your SegyeNovels account.
        </p>
      </div>

      {!token ? (
        <div style={{
          background: 'rgba(239, 68, 68, 0.12)',
          border: '1px solid rgba(239, 68, 68, 0.35)',
          borderRadius: '12px',
          padding: '16px',
          marginBottom: '20px'
        }}>
          <p style={{ color: '#fca5a5', fontSize: '13px', margin: 0 }}>
            Invalid or missing reset link. Please request a fresh password reset email.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#e2e8f0', marginBottom: '6px' }}>
              New Password
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="At least 8 characters"
                style={{
                  width: '100%',
                  padding: '12px 42px 12px 14px',
                  borderRadius: '8px',
                  background: '#161920',
                  border: '1px solid #2a313d',
                  color: '#ffffff',
                  fontSize: '14px',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  fontSize: '12px'
                }}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#e2e8f0', marginBottom: '6px' }}>
              Confirm New Password
            </label>
            <input
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="Re-enter your password"
              style={{
                width: '100%',
                padding: '12px 14px',
                borderRadius: '8px',
                background: '#161920',
                border: '1px solid #2a313d',
                color: '#ffffff',
                fontSize: '14px',
                outline: 'none',
                boxSizing: 'border-box'
              }}
            />
          </div>

          {errorMsg && (
            <p style={{ color: '#ef4444', fontSize: '12px', margin: 0 }}>
              {errorMsg}
            </p>
          )}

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
            {isSubmitting ? 'Updating Password...' : 'Save New Password'}
          </button>
        </form>
      )}

      <div style={{ marginTop: '22px', display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#94a3b8' }}>
        <Link href="/forgot-password" prefetch={false} style={{ color: '#a78bfa', fontWeight: '600', textDecoration: 'none' }}>
          Request New Link
        </Link>
        <Link href="/login" prefetch={false} style={{ color: '#94a3b8', textDecoration: 'none' }}>
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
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
      <Suspense fallback={<div style={{ color: '#9ca3af' }}>Loading...</div>}>
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
