import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { ShieldCheck, LogOut, Lock, Mail, RefreshCw } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { ASSET_PATHS } from '../lib/constants';

interface AuthGateProps {
  user: User | null;
  authReady: boolean;
  onRefreshSession: () => void;
}

type AuthMode = 'signin' | 'signup' | 'reset';

export const AuthGate: React.FC<AuthGateProps> = ({
  user,
  authReady,
  onRefreshSession,
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete Google sign-in.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setErrorMsg('Please enter your email address.');
      setBusy(false);
      return;
    }

    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, normalizedEmail);
        setInfoMsg('Password reset link sent. Check your inbox.');
        setMode('signin');
      } else if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
        await sendEmailVerification(cred.user);
        setInfoMsg(
          'Account created. Please verify your email address via the link sent to your inbox.',
        );
      } else {
        await signInWithEmailAndPassword(auth, normalizedEmail, password);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('auth/operation-not-allowed')) {
        setErrorMsg(
          'Email/Password sign-in is not enabled yet in the Firebase Console. Enable it under Authentication > Sign-in method.',
        );
      } else if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
        setErrorMsg('Invalid email or password.');
      } else if (msg.includes('auth/email-already-in-use')) {
        setErrorMsg('An account already exists for this email. Switch to Sign In.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await sendEmailVerification(auth.currentUser);
      setInfoMsg('Verification email sent. Check your inbox and spam folder.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!auth.currentUser) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      onRefreshSession();
      if (!auth.currentUser.emailVerified) {
        setInfoMsg('Email is not verified yet. Please click the verification link in your email.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not refresh session.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await signOut(auth);
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0E0B12] text-[#EDE8F0]">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-full border border-[#C6A15B]/40 flex items-center justify-center">
            <Lock className="w-5 h-5 text-[#C6A15B]" />
          </div>
          <p className="font-display text-xl tracking-wide text-[#E8D5B5]">
            Verifying Archive Sanctuary…
          </p>
        </div>
      </div>
    );
  }

  // Signed in, awaiting email verification
  if (user && !user.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#0E0B12] text-[#EDE8F0]">
        <div className="max-w-md w-full rounded-xl border border-[#3B2B3F] bg-[#17121E] p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-full border border-[#C6A15B]/40 flex items-center justify-center bg-[#211A2B]">
            <Mail className="w-6 h-6 text-[#C6A15B]" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-semibold text-[#F1E6D0]">
              Verify Your Email
            </h1>
            <p className="text-sm text-[#B8AFC4] leading-relaxed">
              You are signed in as <span className="text-[#EDE8F0] font-medium">{user.email}</span>.
              Verify your email address to unlock your own private, isolated archive.
            </p>
          </div>

          {infoMsg && (
            <div className="p-3 rounded-lg border border-emerald-500/40 bg-emerald-950/20 text-xs text-emerald-300">
              {infoMsg}
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-950/30 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={handleCheckVerified}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#C6A15B] text-[#140F1A] text-sm font-semibold hover:bg-[#D5B26E] transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className="w-4 h-4" />
              <span>I&apos;ve Verified — Unlock Archive</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleResendVerification}
              className="w-full px-4 py-2.5 rounded-lg border border-[#3E324D] bg-[#211A2B] text-xs font-medium text-[#EDE8F0] hover:bg-[#2B2238] transition-colors cursor-pointer disabled:opacity-60"
            >
              Resend Verification Email
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleSignOut}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs text-[#8E849C] hover:text-[#EDE8F0] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[#0E0B12] text-[#EDE8F0]">
      <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 rounded-2xl overflow-hidden border border-[#32283E] bg-[#17121E]">
        <div className="relative min-h-[240px] md:min-h-[540px] bg-[#120E18]">
          <img
            src={ASSET_PATHS.crest}
            alt="Antique astrolabe and seal of The World Archives"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0E0B12]/90 via-[#0E0B12]/30 to-transparent" />
          <div className="absolute bottom-6 left-6 right-6 space-y-1">
            <p className="text-xs tracking-wider text-[#C6A15B]">Open To All · Private To You</p>
            <p className="font-display text-2xl text-[#F5EFE6] leading-snug">
              Every user receives their own private, isolated universe, lore, and conversations.
            </p>
          </div>
        </div>

        <div className="p-7 md:p-9 flex flex-col justify-between space-y-6">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5 text-xs text-[#C6A15B]">
              <ShieldCheck className="w-4 h-4" />
              <span>Create Your Own Archive</span>
            </div>
            <h1 className="font-display text-4xl font-semibold text-[#F5EFE6] tracking-tight text-balance">
              The World Archives
            </h1>
            <p className="text-xs text-[#B8AFC4] leading-relaxed">
              Anyone can sign in with Google or create an email account. Your characters, lore,
              storylines, and AI chats stay completely private to your own account.
            </p>
          </div>

          <div className="space-y-4">
            {infoMsg && (
              <div className="p-3 rounded-lg border border-emerald-500/40 bg-emerald-950/20 text-xs text-emerald-300">
                {infoMsg}
              </div>
            )}
            {errorMsg && (
              <div className="p-3 rounded-lg border border-red-500/40 bg-red-950/30 text-xs text-red-200">
                {errorMsg}
              </div>
            )}

            {/* Google Sign-In */}
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 px-5 rounded-lg bg-[#C6A15B] text-[#140F1A] font-semibold text-sm hover:bg-[#D5B26E] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Authenticating…' : 'Continue with Google'}
            </button>

            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-[#2C2338]" />
              <span className="text-[11px] text-[#7C728A]">or sign in with email</span>
              <div className="flex-1 h-px bg-[#2C2338]" />
            </div>

            {/* Email & Password Form */}
            <form onSubmit={handleEmailSubmit} className="space-y-3">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#120E18] border border-[#2C2338]">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className={`flex-1 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-[#251D31] text-[#E8D5B5]'
                      : 'text-[#8E849C] hover:text-[#EDE8F0]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className={`flex-1 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-[#251D31] text-[#E8D5B5]'
                      : 'text-[#8E849C] hover:text-[#EDE8F0]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <div>
                <label className="block text-[11px] text-[#ABA1B8] mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2 rounded-lg border border-[#32283E] bg-[#120E18] text-sm text-[#EDE8F0] focus:outline-none focus:border-[#C6A15B]"
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-[#ABA1B8]">Password</label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setErrorMsg('');
                          setInfoMsg('');
                        }}
                        className="text-[11px] text-[#C6A15B] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3 py-2 rounded-lg border border-[#32283E] bg-[#120E18] text-sm text-[#EDE8F0] focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-lg border border-[#3E324D] bg-[#211A2B] text-sm font-medium text-[#EDE8F0] hover:border-[#C6A15B] transition-colors cursor-pointer disabled:opacity-60"
              >
                {mode === 'reset'
                  ? 'Send Password Reset Email'
                  : mode === 'signup'
                    ? 'Create Email Account'
                    : 'Sign In with Email'}
              </button>

              {mode === 'reset' && (
                <button
                  type="button"
                  onClick={() => setMode('signin')}
                  className="w-full text-xs text-[#8E849C] hover:text-[#EDE8F0] cursor-pointer"
                >
                  Back to Sign In
                </button>
              )}
            </form>

            <p className="text-[11px] text-[#7C728A] leading-relaxed">
              Your universe data is isolated to your own verified account and never shared across
              accounts.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
