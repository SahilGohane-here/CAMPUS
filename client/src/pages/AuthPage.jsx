import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, GraduationCap, Loader2, Sparkles, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../services/api.js';

export function AuthPage() {
  const { login, register } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const urlToken = params.get('token') || '';

  const initialMode =
    location.pathname === '/verify-email'
      ? 'verify'
      : location.pathname === '/reset-password'
      ? 'reset'
      : 'login';

  const [mode, setMode] = useState(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [college, setCollege] = useState('');
  const [university, setUniversity] = useState('');
  const [course, setCourse] = useState('');
  const [branch, setBranch] = useState('');
  const [token, setToken] = useState(urlToken);
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfo('');

    try {
      if (mode === 'login') {
        await login(identifier, password);
        navigate('/');
      } else if (mode === 'register') {
        await register({
          fullName,
          username,
          email,
          password,
          college,
          university,
          course,
          branch,
        });
        navigate('/');
      } else if (mode === 'forgot') {
        const res = await apiRequest('/auth/forgot-password', {
          method: 'POST',
          body: { email },
        });
        setInfo(res.message || 'Check your email for password reset instructions.');
      } else if (mode === 'reset') {
        await apiRequest('/auth/reset-password', {
          method: 'POST',
          body: { token, newPassword },
        });
        setInfo('Password updated successfully. You can now log in.');
        setMode('login');
      } else if (mode === 'verify') {
        await apiRequest('/auth/verify-email', {
          method: 'POST',
          body: { token },
        });
        setInfo('Email verified! You can now log in.');
        setMode('login');
      }
    } catch (err) {
      setError(err.message || 'Authentication error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center p-4">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
        {/* Brand Column */}
        <div className="space-y-5 px-2">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#1877F2] text-white flex items-center justify-center font-bold text-2xl shadow">
              C
            </div>
            <div>
              <h1 className="text-[28px] font-bold text-[#1877F2] leading-tight">CAMPUS</h1>
              <p className="text-[14px] text-[var(--text-secondary)] font-medium">
                Learn Together. Share Knowledge. Study Smarter.
              </p>
            </div>
          </div>

          <h2 className="text-[22px] sm:text-[26px] font-bold leading-snug">
            India&apos;s Educational Social Network, Classroom &amp; AI Study Companion
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div className="campus-card p-3.5 flex items-start gap-2.5">
              <BookOpen className="w-5 h-5 text-[#1877F2] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[14px]">Handwritten &amp; PDF Notes</p>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Multi-page note photo galleries, PDF.js previews &amp; ZIP downloads.
                </p>
              </div>
            </div>
            <div className="campus-card p-3.5 flex items-start gap-2.5">
              <GraduationCap className="w-5 h-5 text-[#42B72A] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[14px]">Virtual Classrooms</p>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Streams, materials, assignments, grading &amp; teacher badges.
                </p>
              </div>
            </div>
            <div className="campus-card p-3.5 flex items-start gap-2.5">
              <Users className="w-5 h-5 text-[#1877F2] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[14px]">Chats &amp; Communities</p>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Real-time personal chats, study groups &amp; subject communities.
                </p>
              </div>
            </div>
            <div className="campus-card p-3.5 flex items-start gap-2.5">
              <Sparkles className="w-5 h-5 text-[#7C3AED] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[14px]">BYOK AI Study Assistant</p>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Use Gemini, OpenAI, Anthropic, or your own custom endpoint with RAG.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Form Card */}
        <div className="campus-card p-6 sm:p-8 w-full max-w-md mx-auto">
          <div className="flex gap-2 mb-5 border-b campus-divider pb-3">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 py-2 rounded-md text-[14px] font-semibold ${
                mode === 'login' ? 'bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2]' : 'text-[var(--text-secondary)]'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`flex-1 py-2 rounded-md text-[14px] font-semibold ${
                mode === 'register' ? 'bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2]' : 'text-[var(--text-secondary)]'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-md bg-[#FA383E]/15 text-[#FA383E] px-3 py-2 text-[13px] font-medium">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-4 rounded-md bg-[#42B72A]/15 text-[#42B72A] px-3 py-2 text-[13px] font-medium">
              {info}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'login' && (
              <>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Email or username"
                  className="campus-input w-full rounded-md px-3.5 py-2.5 text-[15px]"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="campus-input w-full rounded-md px-3.5 py-2.5 text-[15px]"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="campus-btn-primary w-full py-2.5 text-[15px] flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Log In
                </button>
                <div className="flex justify-between text-[13px] pt-1">
                  <button
                    type="button"
                    onClick={() => setMode('forgot')}
                    className="text-[#1877F2] hover:underline"
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('verify')}
                    className="text-[var(--text-secondary)] hover:underline"
                  >
                    Verify email token
                  </button>
                </div>
              </>
            )}

            {mode === 'register' && (
              <>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full name *"
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Username *"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email *"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                </div>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min 8 characters) *"
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={college}
                    onChange={(e) => setCollege(e.target.value)}
                    placeholder="College (optional)"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                  <input
                    type="text"
                    value={university}
                    onChange={(e) => setUniversity(e.target.value)}
                    placeholder="University (optional)"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={course}
                    onChange={(e) => setCourse(e.target.value)}
                    placeholder="Course (optional)"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="Branch (optional)"
                    className="campus-input rounded-md px-3 py-2 text-[14px]"
                  />
                </div>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Teachers receive verified Teacher badges after platform admin verification.
                </p>
                <button
                  type="submit"
                  disabled={loading}
                  className="campus-btn-primary w-full py-2.5 text-[15px] flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Create CAMPUS Account
                </button>
              </>
            )}

            {mode === 'forgot' && (
              <>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  Enter your account email to receive a password reset token.
                </p>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                />
                <button type="submit" disabled={loading} className="campus-btn-primary w-full py-2 text-[14px]">
                  Send Reset Link
                </button>
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  className="text-[13px] text-[#1877F2] hover:underline"
                >
                  Already have a reset token?
                </button>
              </>
            )}

            {mode === 'reset' && (
              <>
                <input
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Reset token"
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                />
                <button type="submit" disabled={loading} className="campus-btn-primary w-full py-2 text-[14px]">
                  Reset Password
                </button>
              </>
            )}

            {mode === 'verify' && (
              <>
                <input
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Email verification token"
                  className="campus-input w-full rounded-md px-3 py-2 text-[14px]"
                />
                <button type="submit" disabled={loading} className="campus-btn-primary w-full py-2 text-[14px]">
                  Verify Email
                </button>
              </>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
